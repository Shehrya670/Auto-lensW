/**
 * Dealer inventory — /api/dealer/inventory  (req.dealer set by loadDealer)
 */
const express = require('express');
const { body, param } = require('express-validator');
const pool = require('../db');
const { requireActiveDealer, audit } = require('../middleware/dealer');
const { validate } = require('../middleware/validate');

const router = express.Router();
const STATUSES = ['in_stock', 'incoming', 'on_order', 'unavailable', 'sold'];

const rules = (optional) => {
    const f = (name) => (optional ? body(name).optional() : body(name));
    return [
        ...(optional ? [] : [body('variant_id').isInt({ min: 1 }).withMessage('Choose a car variant').toInt()]),
        f('colour').trim().isLength({ min: 1, max: 40 }).withMessage('Colour must be 1–40 characters'),
        f('stock_quantity').isInt({ min: 0, max: 9999 }).withMessage('Stock must be a whole number from 0 to 9999').toInt(),
        f('availability_status').isIn(STATUSES).withMessage('Choose an availability status'),
        body('delivery_estimate_days').optional({ values: 'null' }).isInt({ min: 0, max: 365 }).withMessage('Delivery must be 0–365 days').toInt(),
    ];
};

/** Stock and status must agree, so buyers never see "in stock" with zero cars. */
function consistencyError({ stock_quantity: qty, availability_status: status }) {
    if (status === 'in_stock' && qty === 0) return 'A car marked “in stock” needs a stock quantity of at least 1.';
    if (status === 'sold' && qty > 0) return 'Set stock to 0 when marking a car as sold.';
    return null;
}

const SELECT = `
    SELECT i.id, i.variant_id, i.colour, i.stock_quantity, i.availability_status, i.delivery_estimate_days,
           i.created_at, i.updated_at, v.slug AS variant_slug, v.variant_name, v.model_year,
           m.name AS model_name, b.name AS brand_name,
           (SELECT COUNT(*)::int FROM dealer_offers o WHERE o.inventory_id = i.id AND o.status = 'published' AND o.offer_expiry > now()) AS live_offers
    FROM dealer_inventory i
    JOIN car_variants v ON v.id = i.variant_id
    JOIN car_models m ON m.id = v.model_id
    JOIN car_brands b ON b.id = m.brand_id`;

router.get('/', async (req, res) => {
    const { rows } = await pool.query(`${SELECT} WHERE i.dealer_id = $1 ORDER BY b.name, m.name, v.variant_name, i.colour`, [req.dealer.id]);
    res.json({ success: true, inventory: rows });
});

router.post('/', requireActiveDealer, rules(false), validate, async (req, res) => {
    const v = req.valid;
    const err = consistencyError(v);
    if (err) return res.status(400).json({ success: false, error: err });
    const variant = await pool.query('SELECT id FROM car_variants WHERE id = $1 AND is_active', [v.variant_id]);
    if (!variant.rows.length) return res.status(400).json({ success: false, error: 'That car variant is not in the catalogue' });

    try {
        const { rows: [row] } = await pool.query(
            `INSERT INTO dealer_inventory (dealer_id, variant_id, colour, stock_quantity, availability_status, delivery_estimate_days)
             VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
            [req.dealer.id, v.variant_id, v.colour, v.stock_quantity, v.availability_status, v.delivery_estimate_days ?? null]);
        await audit(req.user.id, 'inventory.created', 'dealer_inventory', row.id, { variant_id: v.variant_id });
        const { rows } = await pool.query(`${SELECT} WHERE i.id = $1`, [row.id]);
        return res.status(201).json({ success: true, item: rows[0] });
    } catch (e) {
        if (e.code === '23505') return res.status(409).json({ success: false, error: 'You already list this variant in that colour. Edit the existing line instead.' });
        throw e;
    }
});

router.put('/:id', requireActiveDealer, [param('id').isInt({ min: 1 }).toInt(), ...rules(true)], validate, async (req, res) => {
    const { rows: [current] } = await pool.query('SELECT * FROM dealer_inventory WHERE id = $1 AND dealer_id = $2', [req.valid.id, req.dealer.id]);
    if (!current) return res.status(404).json({ success: false, error: 'Inventory line not found' });

    const next = { ...current };
    for (const k of ['colour', 'stock_quantity', 'availability_status', 'delivery_estimate_days']) {
        if (req.body[k] !== undefined) next[k] = req.valid[k] ?? null;
    }
    const err = consistencyError(next);
    if (err) return res.status(400).json({ success: false, error: err });

    try {
        await pool.query(
            `UPDATE dealer_inventory SET colour = $1, stock_quantity = $2, availability_status = $3, delivery_estimate_days = $4
             WHERE id = $5 AND dealer_id = $6`,
            [next.colour, next.stock_quantity, next.availability_status, next.delivery_estimate_days, current.id, req.dealer.id]);
    } catch (e) {
        if (e.code === '23505') return res.status(409).json({ success: false, error: 'Another line already uses that colour for this variant.' });
        throw e;
    }
    // Keep linked offers' availability in step with the stock they advertise.
    const offerAvailability = ['sold', 'unavailable'].includes(next.availability_status) ? 'unavailable' : next.availability_status;
    await pool.query(
        `UPDATE dealer_offers SET availability_status = $1, delivery_estimate_days = $2
         WHERE inventory_id = $3 AND dealer_id = $4 AND status IN ('draft','published','paused')`,
        [offerAvailability, next.delivery_estimate_days, current.id, req.dealer.id]);
    await audit(req.user.id, 'inventory.updated', 'dealer_inventory', current.id, { availability_status: next.availability_status, stock_quantity: next.stock_quantity });
    const { rows } = await pool.query(`${SELECT} WHERE i.id = $1`, [current.id]);
    return res.json({ success: true, item: rows[0] });
});

router.delete('/:id', requireActiveDealer, [param('id').isInt({ min: 1 }).toInt()], validate, async (req, res) => {
    const live = await pool.query(
        `SELECT COUNT(*)::int AS n FROM dealer_offers WHERE inventory_id = $1 AND dealer_id = $2 AND status = 'published' AND offer_expiry > now()`,
        [req.valid.id, req.dealer.id]);
    if (live.rows[0].n > 0) {
        return res.status(409).json({ success: false, error: 'A live offer uses this stock. Pause or expire that offer first.' });
    }
    const { rows: deleted } = await pool.query('DELETE FROM dealer_inventory WHERE id = $1 AND dealer_id = $2 RETURNING id', [req.valid.id, req.dealer.id]);
    if (!deleted.length) return res.status(404).json({ success: false, error: 'Inventory line not found' });
    await audit(req.user.id, 'inventory.deleted', 'dealer_inventory', req.valid.id);
    return res.json({ success: true });
});

module.exports = router;
