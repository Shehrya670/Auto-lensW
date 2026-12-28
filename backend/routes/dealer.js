/**
 * Dealer portal — /api/dealer   (dealer accounts only)
 *
 *   GET  /me              dealership profile, or { dealer: null } if onboarding is needed
 *   POST /onboarding      create the dealership (starts as 'pending' verification)
 *   PUT  /me              update business details (never verification fields)
 *   GET  /stats           overview numbers for the dashboard
 *   GET  /analytics       views, enquiries, response rate, top vehicles, weekly trend
 *   /inventory, /offers, /leads   see the sub-routers
 */
const express = require('express');
const { body } = require('express-validator');
const pool = require('../db');
const { authMiddleware, authorize } = require('../middleware/auth');
const { loadDealer, audit } = require('../middleware/dealer');
const { validate } = require('../middleware/validate');

const router = express.Router();
router.use(authMiddleware, authorize('dealer'));

const DEALERSHIP_TYPES = ['authorized_3s', 'authorized_sales', 'independent'];
const CITY_RE = /^[\p{L} .'-]{2,60}$/u;
const slugify = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 140) || 'dealer';

const profileRules = (optional) => {
    const f = (name) => (optional ? body(name).optional() : body(name));
    return [
        f('business_name').trim().isLength({ min: 2, max: 150 }).withMessage('Business name must be 2–150 characters'),
        f('owner_name').trim().isLength({ min: 2, max: 120 }).withMessage('Owner name must be 2–120 characters'),
        f('phone').trim().isMobilePhone('any').withMessage('Enter a valid business phone number'),
        f('email').trim().isEmail().withMessage('Enter a valid business email').normalizeEmail(),
        f('city').trim().matches(CITY_RE).withMessage('Enter a valid city'),
        f('address').trim().isLength({ min: 5, max: 300 }).withMessage('Address must be 5–300 characters'),
        f('dealership_type').isIn(DEALERSHIP_TYPES).withMessage('Choose a dealership type'),
        body('registration_number').optional({ values: 'falsy' }).trim().isLength({ max: 80 }).withMessage('Registration number is too long'),
        body('description').optional({ values: 'falsy' }).trim().isLength({ max: 1000 }).withMessage('Description is too long (max 1000 characters)'),
    ];
};

const PUBLIC_FIELDS = ['business_name', 'owner_name', 'phone', 'email', 'city', 'address', 'dealership_type', 'registration_number', 'description'];

router.get('/me', async (req, res) => {
    const { rows } = await pool.query(
        `SELECT id, business_name, slug, owner_name, description, phone, email, address, city, dealership_type,
                registration_number, verification_status, verification_notes, verified_at, is_demo, created_at
         FROM dealers WHERE owner_user_id = $1`, [req.user.id]);
    res.json({ success: true, dealer: rows[0] || null });
});

router.post('/onboarding', profileRules(false), validate, async (req, res) => {
    const existing = await pool.query('SELECT id FROM dealers WHERE owner_user_id = $1', [req.user.id]);
    if (existing.rows.length) return res.status(409).json({ success: false, error: 'Your dealership is already registered' });

    const v = req.valid;
    const base = slugify(v.business_name);
    const taken = await pool.query('SELECT slug FROM dealers WHERE slug = $1 OR slug LIKE $2', [base, `${base}-%`]);
    const used = new Set(taken.rows.map((r) => r.slug));
    let slug = base;
    for (let n = 2; used.has(slug); n += 1) slug = `${base}-${n}`;

    const { rows: [dealer] } = await pool.query(
        `INSERT INTO dealers (owner_user_id, business_name, slug, owner_name, description, phone, email, address,
            city, dealership_type, registration_number, verification_status)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'pending')
         RETURNING id, business_name, slug, city, verification_status, created_at`,
        [req.user.id, v.business_name, slug, v.owner_name, v.description || null, v.phone, v.email, v.address,
         v.city, v.dealership_type, v.registration_number || null]);
    await audit(req.user.id, 'dealer.onboarded', 'dealer', dealer.id, { business_name: dealer.business_name });
    return res.status(201).json({ success: true, dealer });
});

// Everything below needs an existing dealership.
router.use(loadDealer);

router.put('/me', profileRules(true), validate, async (req, res) => {
    const sets = [];
    const values = [];
    for (const key of PUBLIC_FIELDS) {
        if (req.body[key] === undefined) continue;
        values.push(req.valid[key] === '' ? null : req.valid[key] ?? null);
        sets.push(`${key} = $${values.length}`);
    }
    if (!sets.length) return res.status(400).json({ success: false, error: 'Nothing to update' });
    values.push(req.dealer.id);
    const { rows } = await pool.query(
        `UPDATE dealers SET ${sets.join(', ')} WHERE id = $${values.length}
         RETURNING id, business_name, slug, owner_name, description, phone, email, address, city, dealership_type,
                   registration_number, verification_status, verification_notes, verified_at, is_demo, created_at`,
        values);
    await audit(req.user.id, 'dealer.profile_updated', 'dealer', req.dealer.id, { fields: Object.keys(req.body).filter((k) => PUBLIC_FIELDS.includes(k)) });
    return res.json({ success: true, dealer: rows[0] });
});

router.get('/stats', async (req, res) => {
    const id = req.dealer.id;
    const { rows: [s] } = await pool.query(`
        SELECT
          (SELECT COUNT(*)::int FROM dealer_offers WHERE dealer_id = $1 AND status = 'published' AND offer_expiry > now()) AS active_offers,
          (SELECT COUNT(*)::int FROM dealer_offers WHERE dealer_id = $1 AND status = 'draft')  AS draft_offers,
          (SELECT COUNT(*)::int FROM dealer_offers WHERE dealer_id = $1 AND status = 'published'
                 AND offer_expiry > now() AND offer_expiry < now() + interval '3 days')        AS expiring_soon,
          (SELECT COUNT(*)::int FROM dealer_inventory WHERE dealer_id = $1)                     AS inventory_lines,
          (SELECT COALESCE(SUM(stock_quantity), 0)::int FROM dealer_inventory
                 WHERE dealer_id = $1 AND availability_status = 'in_stock')                     AS units_in_stock,
          (SELECT COALESCE(SUM(view_count), 0)::int FROM dealer_offers WHERE dealer_id = $1)    AS offer_views,
          (SELECT COUNT(*)::int FROM enquiries WHERE dealer_id = $1 AND status <> 'cancelled')  AS total_enquiries,
          (SELECT COUNT(*)::int FROM enquiries WHERE dealer_id = $1 AND status = 'new')         AS pending_enquiries,
          (SELECT COUNT(responded_at)::int FROM enquiries WHERE dealer_id = $1 AND status <> 'cancelled') AS responded_enquiries,
          (SELECT COUNT(*)::int FROM enquiries WHERE dealer_id = $1 AND status = 'closed_won')  AS won_enquiries`, [id]);

    const rate = (num, den) => (den > 0 ? Math.round((num / den) * 100) : null);
    res.json({
        success: true,
        stats: {
            ...s,
            response_rate: rate(s.responded_enquiries, s.total_enquiries),
            lead_conversion: rate(s.won_enquiries, s.total_enquiries),
        },
        dealer: { verification_status: req.dealer.verification_status, business_name: req.dealer.business_name, is_demo: req.dealer.is_demo },
    });
});

router.get('/analytics', async (req, res) => {
    const id = req.dealer.id;
    const [vehicles, weekly, response] = await Promise.all([
        pool.query(`
            SELECT v.slug, b.name AS brand, m.name AS model, v.variant_name,
                   COALESCE(SUM(o.view_count), 0)::int AS views,
                   (SELECT COUNT(*)::int FROM enquiries e WHERE e.dealer_id = $1 AND e.variant_id = v.id AND e.status <> 'cancelled') AS enquiries,
                   COUNT(o.id)::int AS offers
            FROM dealer_offers o
            JOIN car_variants v ON v.id = o.variant_id
            JOIN car_models m ON m.id = v.model_id
            JOIN car_brands b ON b.id = m.brand_id
            WHERE o.dealer_id = $1
            GROUP BY v.id, b.name, m.name
            ORDER BY views DESC, enquiries DESC
            LIMIT 8`, [id]),
        pool.query(`
            SELECT to_char(w.week, 'YYYY-MM-DD') AS week_start,
                   COUNT(e.id)::int AS enquiries,
                   COUNT(e.responded_at)::int AS responded
            FROM generate_series(date_trunc('week', now()) - interval '7 weeks', date_trunc('week', now()), interval '1 week') AS w(week)
            LEFT JOIN enquiries e ON e.dealer_id = $1 AND e.status <> 'cancelled'
                 AND e.created_at >= w.week AND e.created_at < w.week + interval '1 week'
            GROUP BY w.week ORDER BY w.week`, [id]),
        pool.query(`
            SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM (responded_at - created_at)) / 3600) AS median_hours
            FROM enquiries WHERE dealer_id = $1 AND responded_at IS NOT NULL AND responded_at >= created_at`, [id]),
    ]);
    const median = response.rows[0]?.median_hours;
    res.json({
        success: true,
        top_vehicles: vehicles.rows,
        weekly_enquiries: weekly.rows,
        median_response_hours: median === null || median === undefined ? null : Math.round(Number(median) * 10) / 10,
    });
});

router.use('/inventory', require('./dealerInventory'));
router.use('/offers', require('./dealerOffers'));
router.use('/leads', require('./dealerLeads'));
router.use('/', require('./dealerSaas'));

module.exports = router;
