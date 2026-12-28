/**
 * AutoLens v2.0 Dealer Portal — /api/dealer (dealer accounts only)
 * Refactored onto vehicles_3d, vehicle_offers, test_drive_bookings & vehicle_telemetry_events.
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
         FROM dealers WHERE owner_user_id = $1`,
        [req.user.id]
    );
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
         v.city, v.dealership_type, v.registration_number || null]
    );
    await audit(req.user.id, 'dealer.onboarded', 'dealer', dealer.id, { business_name: dealer.business_name });
    return res.status(201).json({ success: true, dealer });
});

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
        values
    );
    await audit(req.user.id, 'dealer.profile_updated', 'dealer', req.dealer.id, { fields: Object.keys(req.body).filter((k) => PUBLIC_FIELDS.includes(k)) });
    return res.json({ success: true, dealer: rows[0] });
});

router.get('/stats', async (req, res) => {
    const id = req.dealer.id;
    const { rows: [s] } = await pool.query(
        `SELECT
          (SELECT COUNT(*)::int FROM vehicles_3d WHERE dealer_id = $1 AND status = 'published') AS active_listings,
          (SELECT COUNT(*)::int FROM vehicles_3d WHERE dealer_id = $1 AND status = 'draft') AS draft_listings,
          (SELECT COUNT(*)::int FROM vehicles_3d WHERE dealer_id = $1 AND status = 'sold') AS sold_listings,
          (SELECT COUNT(*)::int FROM vehicles_3d WHERE dealer_id = $1 AND status = 'published' AND published_at < now() - interval '30 days') AS aging_30d,
          (SELECT COALESCE(SUM(view_count), 0)::int FROM vehicles_3d WHERE dealer_id = $1) AS total_views,
          (SELECT COALESCE(SUM(whatsapp_click_count), 0)::int FROM vehicles_3d WHERE dealer_id = $1) AS whatsapp_leads,
          (SELECT COUNT(*)::int FROM vehicle_offers o JOIN vehicles_3d v ON v.id = o.vehicle_id WHERE v.dealer_id = $1 AND o.status = 'pending') AS pending_offers,
          (SELECT COUNT(*)::int FROM test_drive_bookings b JOIN vehicles_3d v ON v.id = b.vehicle_id WHERE v.dealer_id = $1 AND b.status = 'requested') AS pending_bookings`,
        [id]
    );
    return res.json({
        success: true,
        stats: s,
        dealer: {
            verification_status: req.dealer.verification_status,
            business_name: req.dealer.business_name,
            slug: req.dealer.slug,
            is_demo: req.dealer.is_demo,
        },
    });
});

router.get('/analytics', async (req, res) => {
    const id = req.dealer.id;
    const [topRes, agingRes] = await Promise.all([
        pool.query(
            `SELECT id, slug, title, status, asking_price, view_count, whatsapp_click_count,
                    published_at,
                    CASE WHEN published_at IS NOT NULL THEN GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (now() - published_at)) / 86400))::int ELSE 0 END AS days_on_market
             FROM vehicles_3d
             WHERE dealer_id = $1
             ORDER BY view_count DESC, created_at DESC
             LIMIT 12`,
            [id]
        ),
        pool.query(
            `SELECT id, slug, title, asking_price,
                    GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (now() - published_at)) / 86400))::int AS days_on_market
             FROM vehicles_3d
             WHERE dealer_id = $1 AND status = 'published' AND published_at < now() - interval '30 days'
             ORDER BY published_at ASC`,
            [id]
        ),
    ]);
    return res.json({
        success: true,
        top_vehicles: topRes.rows.map((r) => ({ ...r, asking_price: Number(r.asking_price) })),
        aging_alerts: agingRes.rows.map((r) => ({ ...r, asking_price: Number(r.asking_price) })),
    });
});

router.use('/', require('./dealerSaas'));

module.exports = router;
