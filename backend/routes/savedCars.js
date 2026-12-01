/**
 * Buyer saved cars — /api/saved-cars  (exact variants, not legacy listings)
 *
 *   GET    /api/saved-cars              saved cars with live offer summaries
 *   GET    /api/saved-cars/ids          just the variant ids (for heart toggles)
 *   POST   /api/saved-cars/:variantId   save (idempotent)
 *   DELETE /api/saved-cars/:variantId   remove (idempotent)
 */
const express = require('express');
const { param, validationResult } = require('express-validator');
const pool = require('../db');
const { authMiddleware, authorize } = require('../middleware/auth');
const { getSummaries } = require('../services/catalogService');

const router = express.Router();
const MAX_SAVED = 50;

router.use(authMiddleware, authorize('buyer', 'seller'));

const variantIdParam = [param('variantId').isInt({ min: 1 }).withMessage('Invalid car id').toInt()];
const validate = (req, res, next) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ success: false, error: errors.array()[0].msg });
    return next();
};

router.get('/', async (req, res) => {
    const { rows } = await pool.query(
        'SELECT variant_id, created_at FROM saved_cars WHERE user_id = $1 ORDER BY created_at DESC',
        [req.user.id]);
    const savedAt = new Map(rows.map((r) => [r.variant_id, r.created_at]));
    const cars = await getSummaries({ ids: rows.map((r) => r.variant_id) });
    res.json({ success: true, cars: cars.map((c) => ({ ...c, saved_at: savedAt.get(c.id) })) });
});

router.get('/ids', async (req, res) => {
    const { rows } = await pool.query('SELECT variant_id FROM saved_cars WHERE user_id = $1', [req.user.id]);
    res.json({ success: true, ids: rows.map((r) => r.variant_id) });
});

router.post('/:variantId', variantIdParam, validate, async (req, res) => {
    const { variantId } = req.params;
    const exists = await pool.query('SELECT 1 FROM car_variants WHERE id = $1 AND is_active', [variantId]);
    if (!exists.rows.length) return res.status(404).json({ success: false, error: 'Car not found' });

    const count = await pool.query('SELECT COUNT(*)::int AS n FROM saved_cars WHERE user_id = $1', [req.user.id]);
    if (count.rows[0].n >= MAX_SAVED) {
        return res.status(409).json({ success: false, error: `You can save up to ${MAX_SAVED} cars. Remove one first.` });
    }
    await pool.query(
        'INSERT INTO saved_cars (user_id, variant_id) VALUES ($1, $2) ON CONFLICT (user_id, variant_id) DO NOTHING',
        [req.user.id, variantId]);
    return res.status(201).json({ success: true });
});

router.delete('/:variantId', variantIdParam, validate, async (req, res) => {
    await pool.query('DELETE FROM saved_cars WHERE user_id = $1 AND variant_id = $2', [req.user.id, req.params.variantId]);
    res.json({ success: true });
});

module.exports = router;
