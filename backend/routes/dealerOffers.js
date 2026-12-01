/**
 * Dealer offers — /api/dealer/offers  (req.dealer set by loadDealer)
 *
 * Rules
 *   - A cost sent as null (or omitted) means "not provided" — never zero.
 *   - Only VERIFIED dealerships can publish. Pending dealers may prepare drafts.
 *   - Editing an offer resets its admin verification to 'unverified'.
 *   - 'suspended' offers were suspended by an administrator and are read-only here.
 */
const express = require('express');
const { body, param } = require('express-validator');
const pool = require('../db');
const repo = require('../services/catalogRepository');
const { scoreGroup } = require('../services/catalogService');
const { requireActiveDealer, audit } = require('../middleware/dealer');
const { validate } = require('../middleware/validate');

const router = express.Router();

const COST_FIELDS = ['discount_amount', 'additional_charges', 'insurance_cost', 'registration_cost', 'other_costs', 'booking_amount'];
const EDITABLE = ['inventory_id', 'city', 'colour', 'base_price', ...COST_FIELDS, 'other_costs_note', 'booking_refundable',
    'payment_terms', 'refund_policy', 'availability_status', 'delivery_estimate_days', 'offer_expiry'];
const MAX_EXPIRY_DAYS = 90;

const money = (name, label) => body(name).optional({ values: 'null' })
    .isInt({ min: 0, max: 1e11 }).withMessage(`${label} must be a whole number of rupees, or empty if not provided`).toInt();

const rules = (optional) => {
    const f = (name) => (optional ? body(name).optional() : body(name));
    return [
        ...(optional ? [] : [body('variant_id').isInt({ min: 1 }).withMessage('Choose a car variant').toInt()]),
        body('inventory_id').optional({ values: 'null' }).isInt({ min: 1 }).withMessage('Invalid inventory line').toInt(),
        body('city').optional({ values: 'falsy' }).trim().matches(/^[\p{L} .'-]{2,60}$/u).withMessage('Enter a valid city'),
        body('colour').optional({ values: 'null' }).trim().isLength({ max: 40 }).withMessage('Colour is too long'),
        f('base_price').isInt({ min: 1, max: 1e11 }).withMessage('Base price must be a whole number of rupees').toInt(),
        money('discount_amount', 'Discount'),
        money('additional_charges', 'Additional charges'),
        money('insurance_cost', 'Insurance'),
        money('registration_cost', 'Registration'),
        money('other_costs', 'Other costs'),
        money('booking_amount', 'Booking amount'),
        body('other_costs_note').optional({ values: 'null' }).trim().isLength({ max: 200 }).withMessage('Note is too long'),
        body('booking_refundable').optional({ values: 'null' }).isBoolean({ strict: true }).withMessage('Refundable must be yes, no or not stated'),
        body('payment_terms').optional({ values: 'null' }).trim().isLength({ max: 500 }).withMessage('Payment terms are too long'),
        body('refund_policy').optional({ values: 'null' }).trim().isLength({ max: 500 }).withMessage('Refund policy is too long'),
        body('availability_status').optional({ values: 'null' }).isIn(['in_stock', 'incoming', 'on_order', 'unavailable']).withMessage('Choose an availability'),
        body('delivery_estimate_days').optional({ values: 'null' }).isInt({ min: 0, max: 365 }).withMessage('Delivery must be 0–365 days').toInt(),
        f('offer_expiry').isISO8601().withMessage('Choose an expiry date'),
        body('status').optional().isIn(['draft', 'published']).withMessage('New offers can be saved as draft or published'),
    ];
};

/** Business rules that span several fields. Returns an error message or null. */
function crossFieldError(o) {
    if (o.discount_amount != null && o.discount_amount > o.base_price) return 'Discount cannot be larger than the base price.';
    if (o.booking_amount != null && o.booking_amount > o.base_price) return 'Booking amount cannot be larger than the base price.';
    const expiry = new Date(o.offer_expiry);
    if (Number.isNaN(expiry.getTime())) return 'Choose a valid expiry date.';
    if (expiry <= new Date()) return 'The expiry date must be in the future.';
    if (expiry > new Date(Date.now() + MAX_EXPIRY_DAYS * 864e5)) return `Offers can run for at most ${MAX_EXPIRY_DAYS} days.`;
    return null;
}

function publishBlock(dealer) {
    if (dealer.verification_status === 'verified') return null;
    return dealer.verification_status === 'pending'
        ? 'Your dealership is awaiting verification by DriveDeal. Save offers as drafts — you can publish once approved.'
        : 'Your dealership is not verified, so offers cannot be published.';
}

async function checkInventory(inventoryId, dealerId, variantId) {
    if (inventoryId == null) return null;
    const { rows } = await pool.query('SELECT variant_id FROM dealer_inventory WHERE id = $1 AND dealer_id = $2', [inventoryId, dealerId]);
    if (!rows.length) return 'That inventory line does not belong to your dealership.';
    if (rows[0].variant_id !== variantId) return 'The inventory line is for a different variant.';
    return null;
}

const SELECT = `
    SELECT o.*, v.slug AS variant_slug, v.variant_name, v.model_year, v.ex_factory_price,
           m.name AS model_name, b.name AS brand_name,
           (SELECT COUNT(*)::int FROM enquiries e WHERE e.offer_id = o.id AND e.status <> 'cancelled') AS enquiry_count
    FROM dealer_offers o
    JOIN car_variants v ON v.id = o.variant_id
    JOIN car_models m ON m.id = v.model_id
    JOIN car_brands b ON b.id = m.brand_id`;

const NUMERIC = ['base_price', ...COST_FIELDS, 'ex_factory_price'];
const toApi = (row) => {
    const out = { ...row };
    for (const k of NUMERIC) out[k] = row[k] === null || row[k] === undefined ? null : Number(row[k]);
    out.is_live = row.status === 'published' && new Date(row.offer_expiry) > new Date();
    return out;
};

router.get('/', async (req, res) => {
    const { rows } = await pool.query(`${SELECT} WHERE o.dealer_id = $1 ORDER BY o.updated_at DESC`, [req.dealer.id]);
    const offers = rows.map(toApi);

    // Where each live offer ranks among all live offers for the same variant.
    const liveVariantIds = [...new Set(offers.filter((o) => o.is_live).map((o) => o.variant_id))];
    if (liveVariantIds.length) {
        const [peerOffers, { weights }] = await Promise.all([repo.getLiveOffers(liveVariantIds), repo.getActiveWeights()]);
        const byVariant = new Map();
        for (const o of peerOffers) {
            if (!byVariant.has(o.variant_id)) byVariant.set(o.variant_id, []);
            byVariant.get(o.variant_id).push(o);
        }
        const rankById = new Map();
        for (const [, group] of byVariant) {
            for (const scored of scoreGroup(group, weights, new Date())) {
                rankById.set(scored.id, { rank: scored.score.rank, of: group.length, total: scored.score.total,
                    is_estimated: scored.score.is_estimated, explanation: scored.score.explanation, missing_data: scored.score.missing_data });
            }
        }
        for (const o of offers) o.deal_score = rankById.get(o.id) || null;
    }
    res.json({ success: true, offers, can_publish: !publishBlock(req.dealer), publish_block_reason: publishBlock(req.dealer) });
});

router.post('/', requireActiveDealer, rules(false), validate, async (req, res) => {
    const v = req.valid;
    const status = v.status || 'draft';
    const err = crossFieldError(v);
    if (err) return res.status(400).json({ success: false, error: err });
    if (status === 'published' && publishBlock(req.dealer)) return res.status(403).json({ success: false, error: publishBlock(req.dealer) });

    const variant = await pool.query('SELECT id FROM car_variants WHERE id = $1 AND is_active', [v.variant_id]);
    if (!variant.rows.length) return res.status(400).json({ success: false, error: 'That car variant is not in the catalogue' });
    const invErr = await checkInventory(v.inventory_id, req.dealer.id, v.variant_id);
    if (invErr) return res.status(400).json({ success: false, error: invErr });

    const { rows: [row] } = await pool.query(
        `INSERT INTO dealer_offers (dealer_id, inventory_id, variant_id, city, colour, base_price, discount_amount,
            additional_charges, insurance_cost, registration_cost, other_costs, other_costs_note, booking_amount,
            booking_refundable, payment_terms, refund_policy, availability_status, delivery_estimate_days,
            offer_expiry, status, verification_status, is_demo)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,'unverified',$21)
         RETURNING id`,
        [req.dealer.id, v.inventory_id ?? null, v.variant_id, v.city || req.dealer.city, v.colour || null, v.base_price,
         v.discount_amount ?? null, v.additional_charges ?? null, v.insurance_cost ?? null, v.registration_cost ?? null,
         v.other_costs ?? null, v.other_costs_note || null, v.booking_amount ?? null, v.booking_refundable ?? null,
         v.payment_terms || null, v.refund_policy || null, v.availability_status ?? null, v.delivery_estimate_days ?? null,
         v.offer_expiry, status, req.dealer.is_demo]);
    await audit(req.user.id, `offer.created_${status}`, 'dealer_offer', row.id, { variant_id: v.variant_id });
    const { rows } = await pool.query(`${SELECT} WHERE o.id = $1`, [row.id]);
    return res.status(201).json({ success: true, offer: toApi(rows[0]) });
});

router.put('/:id', requireActiveDealer, [param('id').isInt({ min: 1 }).toInt(), ...rules(true)], validate, async (req, res) => {
    const { rows: [current] } = await pool.query('SELECT * FROM dealer_offers WHERE id = $1 AND dealer_id = $2', [req.valid.id, req.dealer.id]);
    if (!current) return res.status(404).json({ success: false, error: 'Offer not found' });
    if (current.status === 'suspended') return res.status(403).json({ success: false, error: 'This offer was suspended by DriveDeal and cannot be edited.' });
    if (current.status === 'expired') return res.status(409).json({ success: false, error: 'Expired offers cannot be edited. Create a new offer instead.' });

    const next = { ...current, base_price: Number(current.base_price) };
    for (const k of COST_FIELDS) next[k] = current[k] === null ? null : Number(current[k]);
    const changed = [];
    for (const k of EDITABLE) {
        if (req.body[k] === undefined) continue;
        next[k] = req.valid[k] === '' ? null : req.valid[k] ?? null;
        changed.push(k);
    }
    if (!changed.length) return res.status(400).json({ success: false, error: 'Nothing to update' });
    if (!next.city) next.city = req.dealer.city;
    const err = crossFieldError(next);
    if (err) return res.status(400).json({ success: false, error: err });
    const invErr = await checkInventory(next.inventory_id, req.dealer.id, current.variant_id);
    if (invErr) return res.status(400).json({ success: false, error: invErr });

    const values = changed.map((k) => next[k]);
    const sets = changed.map((k, i) => `${k} = $${i + 1}`);
    values.push(current.id, req.dealer.id);
    await pool.query(
        `UPDATE dealer_offers SET ${sets.join(', ')}, verification_status = 'unverified'
         WHERE id = $${values.length - 1} AND dealer_id = $${values.length}`, values);
    await audit(req.user.id, 'offer.updated', 'dealer_offer', current.id, { fields: changed });
    const { rows } = await pool.query(`${SELECT} WHERE o.id = $1`, [current.id]);
    return res.json({ success: true, offer: toApi(rows[0]) });
});

const TRANSITIONS = {
    draft: ['published', 'expired'],
    published: ['paused', 'expired'],
    paused: ['published', 'expired'],
};

router.post('/:id/status', requireActiveDealer, [
    param('id').isInt({ min: 1 }).toInt(),
    body('status').isIn(['published', 'paused', 'expired']).withMessage('Status must be published, paused or expired'),
], validate, async (req, res) => {
    const { rows: [offer] } = await pool.query('SELECT id, status, offer_expiry FROM dealer_offers WHERE id = $1 AND dealer_id = $2', [req.valid.id, req.dealer.id]);
    if (!offer) return res.status(404).json({ success: false, error: 'Offer not found' });
    const target = req.valid.status;
    if (!(TRANSITIONS[offer.status] || []).includes(target)) {
        return res.status(409).json({ success: false, error: `A ${offer.status} offer cannot be changed to ${target}.` });
    }
    if (target === 'published') {
        if (publishBlock(req.dealer)) return res.status(403).json({ success: false, error: publishBlock(req.dealer) });
        if (new Date(offer.offer_expiry) <= new Date()) return res.status(409).json({ success: false, error: 'This offer has passed its expiry date. Edit the expiry before publishing.' });
    }
    await pool.query('UPDATE dealer_offers SET status = $1 WHERE id = $2 AND dealer_id = $3', [target, offer.id, req.dealer.id]);
    await audit(req.user.id, `offer.${target}`, 'dealer_offer', offer.id, { from: offer.status });
    const { rows } = await pool.query(`${SELECT} WHERE o.id = $1`, [offer.id]);
    return res.json({ success: true, offer: toApi(rows[0]) });
});

router.delete('/:id', requireActiveDealer, [param('id').isInt({ min: 1 }).toInt()], validate, async (req, res) => {
    const { rows } = await pool.query(
        `DELETE FROM dealer_offers WHERE id = $1 AND dealer_id = $2 AND status = 'draft' RETURNING id`, [req.valid.id, req.dealer.id]);
    if (!rows.length) {
        const exists = await pool.query('SELECT status FROM dealer_offers WHERE id = $1 AND dealer_id = $2', [req.valid.id, req.dealer.id]);
        return exists.rows.length
            ? res.status(409).json({ success: false, error: 'Only drafts can be deleted. Expire the offer instead so buyers’ enquiries keep their history.' })
            : res.status(404).json({ success: false, error: 'Offer not found' });
    }
    await audit(req.user.id, 'offer.deleted', 'dealer_offer', req.valid.id);
    return res.json({ success: true });
});

module.exports = router;
