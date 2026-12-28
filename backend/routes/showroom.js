/**
 * Public AutoLens Zero-App 3D Showroom routes — /api/showroom
 *
 *   GET  /api/showroom                  list published 3D vehicles
 *   GET  /api/showroom/:slug            zero-auth 3D player payload (published, reserved, sold)
 *   GET  /api/showroom/:slug/og         WhatsApp / Open Graph rich preview HTML
 *   POST /api/showroom/:slug/telemetry  anonymized buyer engagement event ingestion
 */
const express = require('express');
const rateLimit = require('express-rate-limit');
const { param, query, body } = require('express-validator');
const { authMiddleware } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const service = require('../services/showroomService');
const { answerListingQuestion } = require('../services/aiConciergeService');
const pool = require('../db');

const router = express.Router();
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const BODY_TYPES = ['sedan', 'hatchback', 'suv', 'crossover', 'pickup', 'van', 'kei'];

const telemetryLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: process.env.NODE_ENV === 'test' ? 1000 : 120,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, error: 'Too many telemetry events' },
});

router.get(
    '/',
    authMiddleware,
    [
        query('q').optional({ values: 'falsy' }).trim().isLength({ max: 80 }),
        query('city').optional({ values: 'falsy' }).trim().isLength({ max: 60 }),
        query('make').optional({ values: 'falsy' }).trim().isLength({ max: 60 }),
        query('body_type').optional({ values: 'falsy' }).isIn(BODY_TYPES),
        query('verified_only').optional({ values: 'falsy' }).isBoolean().toBoolean(),
        query('open_to_exchange').optional({ values: 'falsy' }).isBoolean().toBoolean(),
        query('is_fixed_price').optional({ values: 'falsy' }).isBoolean().toBoolean(),
        query('has_interior').optional({ values: 'falsy' }).isBoolean().toBoolean(),
        query('has_3d').optional({ values: 'falsy' }).isBoolean().toBoolean(),
        query('has_inspection').optional({ values: 'falsy' }).isBoolean().toBoolean(),
        query('has_warranty').optional({ values: 'falsy' }).isBoolean().toBoolean(),
        query('min_price').optional({ values: 'falsy' }).isInt({ min: 0 }).toInt(),
        query('max_price').optional({ values: 'falsy' }).isInt({ min: 1 }).toInt(),
        query('min_year').optional({ values: 'falsy' }).isInt({ min: 1980, max: 2100 }).toInt(),
        query('max_year').optional({ values: 'falsy' }).isInt({ min: 1980, max: 2100 }).toInt(),
        query('max_mileage').optional({ values: 'falsy' }).isInt({ min: 0 }).toInt(),
        query('min_grade').optional({ values: 'falsy' }).isFloat({ min: 1, max: 6 }).toFloat(),
        query('seller_type').optional({ values: 'falsy' }).isIn(['dealer', 'individual']),
        query('transmission').optional({ values: 'falsy' }).isIn(['manual', 'automatic', 'cvt', 'dct']),
        query('fuel_type').optional({ values: 'falsy' }).isIn(['petrol', 'diesel', 'hybrid', 'phev', 'electric']),
        query('registration_status').optional({ values: 'falsy' }).isIn(['registered', 'unregistered']),
        query('max_engine_cc').optional({ values: 'falsy' }).isInt({ min: 100, max: 12000 }).toInt(),
        query('max_owner_count').optional({ values: 'falsy' }).isInt({ min: 1, max: 20 }).toInt(),
        query('max_monthly_installment').optional({ values: 'falsy' }).isInt({ min: 10000 }).toInt(),
        query('city_radius_km').optional({ values: 'falsy' }).isInt({ min: 10, max: 500 }).toInt(),
        query('sort').optional({ values: 'falsy' }).isIn(['newest', 'price_asc', 'price_desc', 'mileage_asc', 'best_deal', 'biggest_drop', 'highest_grade', 'recently_inspected']),
        query('page').optional({ values: 'falsy' }).isInt({ min: 1, max: 500 }).toInt(),
        query('limit').optional({ values: 'falsy' }).isInt({ min: 1, max: 48 }).toInt(),
    ],
    validate,
    async (req, res) => {
        const result = await service.listPublicShowrooms(req.valid);
        return res.json({ success: true, ...result });
    }
);

router.get(
    '/:slug/og',
    [param('slug').trim().toLowerCase().matches(SLUG_RE).withMessage('Invalid showroom slug')],
    validate,
    async (req, res) => {
        const detail = await service.getShowroomDetail(req.valid.slug);
        if (!detail) return res.status(404).send('Showroom not found');
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        return res.send(service.renderOgHtml(detail));
    }
);

router.get(
    '/:slug',
    authMiddleware,
    [param('slug').trim().toLowerCase().matches(SLUG_RE).withMessage('Invalid showroom slug')],
    validate,
    async (req, res) => {
        const detail = await service.getShowroomDetail(req.valid.slug);
        if (!detail) {
            return res.status(404).json({ success: false, error: '3D showroom not found' });
        }
        return res.json({ success: true, ...detail });
    }
);

router.post(
    '/:slug/telemetry',
    authMiddleware,
    telemetryLimiter,
    [
        param('slug').trim().toLowerCase().matches(SLUG_RE).withMessage('Invalid showroom slug'),
        body('event_type').isIn(service.TELEMETRY_EVENTS).withMessage('Unknown telemetry event_type'),
        body('source').optional({ values: 'falsy' }).isIn(service.TELEMETRY_SOURCES).withMessage('Unknown telemetry source'),
        body('hotspot_id').optional({ values: 'null' }).isInt({ min: 1 }).toInt(),
        body('duration_sec').optional({ values: 'null' }).isInt({ min: 0, max: 7200 }).toInt(),
        body('session_hash').optional({ values: 'falsy' }).isString().trim().isLength({ max: 64 }),
    ],
    validate,
    async (req, res) => {
        const recorded = await service.logTelemetry(req.valid.slug, req.valid);
        if (!recorded) {
            return res.status(404).json({ success: false, error: '3D showroom not found' });
        }
        return res.status(202).json({ success: true });
    }
);

router.post(
    '/:slug/ask',
    authMiddleware,
    telemetryLimiter,
    [
        param('slug').trim().toLowerCase().matches(SLUG_RE).withMessage('Invalid showroom slug'),
        body('question').isString().trim().isLength({ min: 2, max: 300 }).withMessage('Question is required'),
        body('language').optional().isIn(['en', 'ur']),
    ],
    validate,
    async (req, res) => {
        const detail = await service.getShowroomDetail(req.valid.slug);
        if (!detail) return res.status(404).json({ success: false, error: '3D showroom not found' });
        const taxRes = await pool.query('SELECT * FROM provincial_tax_schedules WHERE is_active = true').catch(() => ({ rows: [] }));
        const reply = answerListingQuestion({
            vehicle: detail.vehicle,
            defects: detail.condition?.defects || [],
            hotspots: detail.hotspots?.all || [],
            question: req.valid.question,
            language: req.valid.language || 'en',
            taxSlabs: taxRes.rows || [],
        });
        return res.json({ success: true, ...reply });
    }
);

module.exports = router;
