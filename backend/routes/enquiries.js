/**
 * Buyer enquiries — /api/enquiries
 *
 *   POST /api/enquiries        request a quotation / ask about a live offer
 *   GET  /api/enquiries/mine   the signed-in buyer's own enquiries, dealer replies and quotations
 *   PATCH /api/enquiries/:id/cancel  buyer withdraws an open enquiry
 *
 * Only buyer accounts can enquire. Dealer and variant are taken from the offer
 * on the server, never from the request body.
 */
const express = require('express');
const rateLimit = require('express-rate-limit');
const { body, param, validationResult } = require('express-validator');
const pool = require('../db');
const repo = require('../services/catalogRepository');
const { authMiddleware, authorize } = require('../middleware/auth');

const router = express.Router();

const enquiryLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    max: 20,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, error: 'Too many enquiries — please try again later' },
});

router.post('/', authMiddleware, authorize('buyer', 'seller'), enquiryLimiter, [
    body('offer_id').isInt({ min: 1 }).withMessage('offer_id is required').toInt(),
    body('enquiry_type').optional().isIn(['quotation', 'availability', 'contact']).withMessage('Unknown enquiry_type'),
    body('message').optional({ values: 'falsy' }).trim().isLength({ max: 1000 }).withMessage('Message is too long (max 1000 characters)'),
], async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
        return res.status(400).json({
            success: false, error: 'Invalid request',
            errors: errors.array().map((e) => ({ field: e.path, message: e.msg })),
        });
    }

    const { offer_id: offerId, enquiry_type: type = 'quotation', message = null } = req.body;
    const offer = await repo.getLiveOfferById(offerId);
    if (!offer) {
        return res.status(404).json({ success: false, error: 'This offer is no longer available' });
    }

    const open = await pool.query(
        `SELECT id FROM enquiries WHERE buyer_id = $1 AND offer_id = $2 AND status IN ('new','responded','quoted')`,
        [req.user.id, offerId]);
    if (open.rows.length) {
        return res.status(409).json({
            success: false, error: 'You already have an open enquiry for this offer', enquiry_id: open.rows[0].id,
        });
    }

    const { rows: [enquiry] } = await pool.query(
        `INSERT INTO enquiries (buyer_id, dealer_id, variant_id, offer_id, enquiry_type, message)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id, status, enquiry_type, created_at`,
        [req.user.id, offer.dealer_id, offer.variant_id, offerId, type, message]);

    await pool.query(
        `INSERT INTO notifications (user_id, title, message, link) VALUES ($1, $2, $3, $4)`,
        [offer.owner_user_id, 'New buyer enquiry',
         `A buyer sent a ${type} request for one of your offers.`, `/dealer/leads?enquiry=${enquiry.id}`],
    ).catch((err) => console.error('notification insert failed:', err.message));

    return res.status(201).json({ success: true, enquiry });
});

router.get('/mine', authMiddleware, async (req, res) => {
    const { rows } = await pool.query(
        `SELECT e.id, e.enquiry_type, e.message, e.status, e.created_at, e.responded_at, e.cancelled_at,
                e.dealer_response, e.offer_id,
                d.business_name AS dealer_name, d.slug AS dealer_slug, d.is_demo AS dealer_is_demo,
                v.slug AS variant_slug, v.variant_name, v.model_year, m.name AS model_name, b.name AS brand_name,
                q.quotation_number, q.total_cost AS quotation_total, q.valid_until AS quotation_valid_until,
                q.cost_breakdown AS quotation_breakdown, q.terms AS quotation_terms, q.created_at AS quotation_created_at
         FROM enquiries e
         JOIN dealers d       ON d.id = e.dealer_id
         JOIN car_variants v  ON v.id = e.variant_id
         JOIN car_models m    ON m.id = v.model_id
         JOIN car_brands b    ON b.id = m.brand_id
         LEFT JOIN LATERAL (SELECT quotation_number, total_cost, valid_until, cost_breakdown, terms, created_at
                            FROM quotations WHERE enquiry_id = e.id
                            ORDER BY created_at DESC LIMIT 1) q ON true
         WHERE e.buyer_id = $1
         ORDER BY e.created_at DESC
         LIMIT 100`, [req.user.id]);

    res.json({
        success: true,
        enquiries: rows.map((r) => ({
            id: r.id,
            enquiry_type: r.enquiry_type,
            message: r.message,
            status: r.status,
            created_at: r.created_at,
            responded_at: r.responded_at,
            cancelled_at: r.cancelled_at,
            dealer_response: r.dealer_response,
            offer_id: r.offer_id,
            dealer: { name: r.dealer_name, slug: r.dealer_slug, is_demo: r.dealer_is_demo },
            car: {
                slug: r.variant_slug, brand: r.brand_name, model: r.model_name,
                variant_name: r.variant_name, model_year: r.model_year,
            },
            quotation: r.quotation_number ? {
                number: r.quotation_number,
                total_cost: Number(r.quotation_total),
                valid_until: r.quotation_valid_until,
                is_expired: new Date(r.quotation_valid_until) < new Date(),
                breakdown: r.quotation_breakdown,
                terms: r.quotation_terms,
                created_at: r.quotation_created_at,
            } : null,
        })),
    });
});

// Buyer withdraws an open enquiry. Closed or already-cancelled enquiries cannot change.
router.patch('/:id/cancel', authMiddleware, [
    param('id').isInt({ min: 1 }).withMessage('Invalid enquiry id').toInt(),
], async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ success: false, error: errors.array()[0].msg });

    const { rows } = await pool.query(
        `UPDATE enquiries SET status = 'cancelled', cancelled_at = now()
         WHERE id = $1 AND buyer_id = $2 AND status IN ('new','responded','quoted')
         RETURNING id, status, cancelled_at, dealer_id`,
        [req.params.id, req.user.id]);
    if (!rows.length) {
        const exists = await pool.query('SELECT status FROM enquiries WHERE id = $1 AND buyer_id = $2', [req.params.id, req.user.id]);
        return exists.rows.length
            ? res.status(409).json({ success: false, error: `This enquiry is already ${exists.rows[0].status.replace('_', ' ')}` })
            : res.status(404).json({ success: false, error: 'Enquiry not found' });
    }

    const owner = await pool.query('SELECT owner_user_id FROM dealers WHERE id = $1', [rows[0].dealer_id]);
    if (owner.rows[0]) {
        await pool.query(
            'INSERT INTO notifications (user_id, title, message, link) VALUES ($1, $2, $3, $4)',
            [owner.rows[0].owner_user_id, 'Enquiry withdrawn', 'A buyer withdrew one of their enquiries.', `/dealer/leads?enquiry=${rows[0].id}`],
        ).catch((err) => console.error('notification insert failed:', err.message));
    }
    const { dealer_id: _omit, ...enquiry } = rows[0];
    return res.json({ success: true, enquiry });
});

module.exports = router;
