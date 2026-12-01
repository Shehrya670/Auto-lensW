/**
 * Dealer leads — /api/dealer/leads  (req.dealer set by loadDealer)
 *
 * A buyer shares their contact details with a dealer by sending that dealer an
 * enquiry, so buyer name / email / phone are returned only on the dealer's own
 * enquiries.
 */
const express = require('express');
const { body, param, query } = require('express-validator');
const pool = require('../db');
const { requireActiveDealer, audit, notify } = require('../middleware/dealer');
const { validate } = require('../middleware/validate');

const router = express.Router();
const OPEN = ['new', 'responded', 'quoted'];
const BREAKDOWN = [
    ['base_price', 1], ['discount', -1], ['additional_charges', 1], ['insurance', 1], ['registration', 1], ['other_costs', 1],
];

const SELECT = `
    SELECT e.id, e.enquiry_type, e.message, e.status, e.created_at, e.responded_at, e.cancelled_at, e.dealer_response,
           e.offer_id, u.name AS buyer_name, u.email AS buyer_email, u.phone AS buyer_phone, u.city AS buyer_city,
           v.slug AS variant_slug, v.variant_name, v.model_year, m.name AS model_name, b.name AS brand_name,
           o.base_price AS offer_base_price, o.status AS offer_status,
           q.quotation_number, q.total_cost AS quotation_total, q.valid_until AS quotation_valid_until
    FROM enquiries e
    JOIN users u         ON u.id = e.buyer_id
    JOIN car_variants v  ON v.id = e.variant_id
    JOIN car_models m    ON m.id = v.model_id
    JOIN car_brands b    ON b.id = m.brand_id
    LEFT JOIN dealer_offers o ON o.id = e.offer_id
    LEFT JOIN LATERAL (SELECT quotation_number, total_cost, valid_until FROM quotations
                       WHERE enquiry_id = e.id ORDER BY created_at DESC LIMIT 1) q ON true`;

const toApi = (r) => ({
    id: r.id,
    enquiry_type: r.enquiry_type,
    message: r.message,
    status: r.status,
    created_at: r.created_at,
    responded_at: r.responded_at,
    cancelled_at: r.cancelled_at,
    dealer_response: r.dealer_response,
    offer: r.offer_id ? { id: r.offer_id, base_price: r.offer_base_price === null ? null : Number(r.offer_base_price), status: r.offer_status } : null,
    buyer: { name: r.buyer_name, email: r.buyer_email, phone: r.buyer_phone, city: r.buyer_city },
    car: { slug: r.variant_slug, brand: r.brand_name, model: r.model_name, variant_name: r.variant_name, model_year: r.model_year },
    quotation: r.quotation_number ? {
        number: r.quotation_number, total_cost: Number(r.quotation_total), valid_until: r.quotation_valid_until,
    } : null,
});

async function loadOwnLead(req, res) {
    const { rows } = await pool.query(`${SELECT} WHERE e.id = $1 AND e.dealer_id = $2`, [req.valid.id, req.dealer.id]);
    if (!rows.length) { res.status(404).json({ success: false, error: 'Lead not found' }); return null; }
    const lead = rows[0];
    if (!OPEN.includes(lead.status)) {
        res.status(409).json({ success: false, error: `This enquiry is ${lead.status === 'cancelled' ? 'withdrawn by the buyer' : 'closed'}.` });
        return null;
    }
    return lead;
}

async function buyerIdOf(enquiryId) {
    const { rows } = await pool.query('SELECT buyer_id FROM enquiries WHERE id = $1', [enquiryId]);
    return rows[0]?.buyer_id;
}

router.get('/', [
    query('status').optional({ values: 'falsy' }).isIn(['open', 'new', 'responded', 'quoted', 'closed', 'cancelled']).withMessage('Unknown status filter'),
], validate, async (req, res) => {
    const filter = req.valid.status;
    const params = [req.dealer.id];
    let where = 'e.dealer_id = $1';
    if (filter === 'open') where += ` AND e.status IN ('new','responded','quoted')`;
    else if (filter === 'closed') where += ` AND e.status IN ('closed_won','closed_lost')`;
    else if (filter) { params.push(filter); where += ` AND e.status = $2`; }
    const { rows } = await pool.query(`${SELECT} WHERE ${where} ORDER BY (e.status = 'new') DESC, e.created_at DESC LIMIT 200`, params);
    res.json({ success: true, leads: rows.map(toApi) });
});

router.post('/:id/respond', requireActiveDealer, [
    param('id').isInt({ min: 1 }).toInt(),
    body('message').trim().isLength({ min: 2, max: 2000 }).withMessage('Write a reply of 2–2000 characters'),
], validate, async (req, res) => {
    const lead = await loadOwnLead(req, res);
    if (!lead) return undefined;
    await pool.query(
        `UPDATE enquiries SET dealer_response = $1, responded_at = COALESCE(responded_at, now()),
                status = CASE WHEN status = 'new' THEN 'responded' ELSE status END
         WHERE id = $2 AND dealer_id = $3`, [req.valid.message, lead.id, req.dealer.id]);
    await notify(await buyerIdOf(lead.id), 'Dealer replied',
        `${req.dealer.business_name} replied about the ${lead.model_name} ${lead.variant_name}.`, '/buyer/enquiries');
    await audit(req.user.id, 'lead.responded', 'enquiry', lead.id);
    const { rows } = await pool.query(`${SELECT} WHERE e.id = $1`, [lead.id]);
    return res.json({ success: true, lead: toApi(rows[0]) });
});

const money = (name) => body(`breakdown.${name}`).optional({ values: 'null' }).isInt({ min: 0, max: 1e11 })
    .withMessage(`${name.replace(/_/g, ' ')} must be a whole number of rupees`).toInt();

router.post('/:id/quotation', requireActiveDealer, [
    param('id').isInt({ min: 1 }).toInt(),
    body('breakdown').isObject().withMessage('Enter the quotation amounts'),
    body('breakdown.base_price').isInt({ min: 1, max: 1e11 }).withMessage('Vehicle price is required').toInt(),
    ...BREAKDOWN.slice(1).map(([k]) => money(k)),
    body('terms').optional({ values: 'falsy' }).trim().isLength({ max: 2000 }).withMessage('Terms are too long'),
    body('valid_until').isISO8601().withMessage('Choose how long the quotation is valid'),
    body('message').optional({ values: 'falsy' }).trim().isLength({ max: 2000 }).withMessage('Message is too long'),
], validate, async (req, res) => {
    const lead = await loadOwnLead(req, res);
    if (!lead) return undefined;

    const validUntil = new Date(req.valid.valid_until);
    if (validUntil <= new Date()) return res.status(400).json({ success: false, error: 'The quotation must be valid until a future date.' });
    if (validUntil > new Date(Date.now() + 60 * 864e5)) return res.status(400).json({ success: false, error: 'A quotation can be valid for at most 60 days.' });

    // The total is computed here from the itemised amounts — a client-sent total is never trusted.
    const items = {};
    let total = 0;
    for (const [key, sign] of BREAKDOWN) {
        const v = req.valid.breakdown?.[key];
        if (v === null || v === undefined) continue;
        items[key] = v;
        total += sign * v;
    }
    if ((items.discount || 0) > items.base_price) return res.status(400).json({ success: false, error: 'Discount cannot be larger than the vehicle price.' });
    if (total <= 0) return res.status(400).json({ success: false, error: 'The quotation total must be more than zero.' });

    // Numbered per enquiry (DD-<dealer>-<enquiry>-<revision>); a concurrent duplicate hits the UNIQUE constraint.
    const seq = await pool.query('SELECT COUNT(*)::int AS n FROM quotations WHERE enquiry_id = $1', [lead.id]);
    const number = `DD-${req.dealer.id}-${lead.id}-${seq.rows[0].n + 1}`;

    try {
        await pool.query(
            `INSERT INTO quotations (enquiry_id, dealer_id, buyer_id, offer_id, quotation_number, total_cost, cost_breakdown, terms, valid_until)
             VALUES ($1, $2, (SELECT buyer_id FROM enquiries WHERE id = $1), $3, $4, $5, $6, $7, $8)`,
            [lead.id, req.dealer.id, lead.offer_id, number, total, JSON.stringify(items), req.valid.terms || null, validUntil.toISOString()]);
    } catch (e) {
        if (e.code === '23505') return res.status(409).json({ success: false, error: 'Another quotation was just sent for this enquiry. Refresh and try again.' });
        throw e;
    }
    await pool.query(
        `UPDATE enquiries SET status = 'quoted', responded_at = COALESCE(responded_at, now()),
                dealer_response = COALESCE($1, dealer_response)
         WHERE id = $2 AND dealer_id = $3`, [req.valid.message || null, lead.id, req.dealer.id]);
    await notify(await buyerIdOf(lead.id), 'Quotation received',
        `${req.dealer.business_name} sent quotation ${number} for the ${lead.model_name} ${lead.variant_name}.`, '/buyer/enquiries?status=quoted');
    await audit(req.user.id, 'lead.quoted', 'enquiry', lead.id, { quotation_number: number, total_cost: total });
    const { rows } = await pool.query(`${SELECT} WHERE e.id = $1`, [lead.id]);
    return res.status(201).json({ success: true, lead: toApi(rows[0]) });
});

router.post('/:id/status', requireActiveDealer, [
    param('id').isInt({ min: 1 }).toInt(),
    body('status').isIn(['closed_won', 'closed_lost']).withMessage('Status must be closed_won or closed_lost'),
], validate, async (req, res) => {
    const lead = await loadOwnLead(req, res);
    if (!lead) return undefined;
    await pool.query('UPDATE enquiries SET status = $1 WHERE id = $2 AND dealer_id = $3', [req.valid.status, lead.id, req.dealer.id]);
    await audit(req.user.id, `lead.${req.valid.status}`, 'enquiry', lead.id);
    const { rows } = await pool.query(`${SELECT} WHERE e.id = $1`, [lead.id]);
    return res.json({ success: true, lead: toApi(rows[0]) });
});

module.exports = router;
