/**
 * AutoLens Phase 8 (Module G) Routes:
 *   GET    /api/tax-schedules                   Active provincial tax schedules
 *   GET    /api/tax-schedules/estimate          Estimate on-road cost (Filer vs Non-Filer)
 *   GET    /api/saved-searches                  Buyer's saved searches (max 10)
 *   POST   /api/saved-searches                  Create saved search (enforces max 10)
 *   PUT    /api/saved-searches/:id              Update / toggle saved search
 *   DELETE /api/saved-searches/:id              Delete saved search
 *   GET    /api/saved-searches/unsubscribe/:tok One-click email/alert unsubscribe
 *   POST   /api/vehicles/:id/report             Report suspicious listing (1 open report / user / listing)
 */
const crypto = require('crypto');
const express = require('express');
const { body, param, query } = require('express-validator');
const pool = require('../db');
const { authMiddleware } = require('../middleware/auth');
const { audit } = require('../middleware/dealer');
const { validate } = require('../middleware/validate');
const { estimateOnRoadCost, VALID_PROVINCES, VALID_REG_TYPES, DEFAULT_SCHEDULES } = require('../services/taxEstimator');

const MAX_SAVED_SEARCHES = 10;
const ALERT_DEDUP_MS = 24 * 60 * 60 * 1000;
const REPORT_REASONS = ['odometer_fraud', 'fake_auction_sheet', 'misleading_price', 'sold_not_updated', 'duplicate_listing', 'other'];

/**
 * Pure alert matcher enforcing 24h anti-spam deduplication & >=1% price-drop check (FR-MKT-06).
 */
function matchSavedSearchesForVehicle({ vehicle, searches = [], priceDropPct = null, nowMs = Date.now() }) {
    if (!vehicle) return [];
    if (priceDropPct !== null && Number(priceDropPct) < 1) return [];

    return searches.filter((s) => {
        if (!s.is_active) return false;
        if (s.last_notified_at) {
            const elapsed = nowMs - new Date(s.last_notified_at).getTime();
            if (elapsed < ALERT_DEDUP_MS) return false;
        }
        const f = s.filters || {};
        if (f.make && vehicle.make && f.make.toLowerCase() !== vehicle.make.toLowerCase()) return false;
        if (f.city && vehicle.city && f.city.toLowerCase() !== vehicle.city.toLowerCase()) return false;
        if (f.max_price && Number(vehicle.asking_price) > Number(f.max_price)) return false;
        if (f.min_year && Number(vehicle.model_year) < Number(f.min_year)) return false;
        if (f.verified_only && vehicle.verification_status !== 'verified') return false;
        if (f.min_grade && (!vehicle.auction_grade || Number(vehicle.auction_grade) < Number(f.min_grade))) return false;
        return true;
    });
}

// ── 1. Public Provincial Tax Schedules & On-Road Estimator ────────────────────
const taxRouter = express.Router();

taxRouter.get('/', async (_req, res) => {
    let schedules = DEFAULT_SCHEDULES;
    try {
        const { rows } = await pool.query(
            'SELECT * FROM provincial_tax_schedules WHERE is_active = true ORDER BY province, reg_type, min_cc ASC'
        );
        if (rows.length > 0) schedules = rows;
    } catch {
        // Fallback to built-in schedules if table hasn't been seeded yet
    }
    return res.json({ success: true, schedules });
});

taxRouter.get(
    '/estimate',
    [
        query('asking_price').isFloat({ min: 1 }).toFloat(),
        query('engine_cc').optional({ values: 'falsy' }).isInt({ min: 50, max: 12000 }).toInt(),
        query('province').optional({ values: 'falsy' }).isIn(VALID_PROVINCES),
        query('reg_type').optional({ values: 'falsy' }).isIn(VALID_REG_TYPES),
        query('is_filer').optional().isBoolean().toBoolean(),
    ],
    validate,
    async (req, res) => {
        let schedules = null;
        try {
            const { rows } = await pool.query(
                'SELECT * FROM provincial_tax_schedules WHERE is_active = true'
            );
            if (rows.length > 0) schedules = rows;
        } catch {
            // use defaults
        }
        const estimate = estimateOnRoadCost({
            askingPrice: req.valid.asking_price,
            engineCc: req.valid.engine_cc ?? null,
            province: req.valid.province || 'ict',
            regType: req.valid.reg_type || 'transfer',
            isFiler: req.valid.is_filer !== undefined ? req.valid.is_filer : true,
            schedules,
        });
        return res.json({ success: true, estimate });
    }
);

// ── 2. Saved Searches & Price-Drop Alerts (/api/saved-searches) ───────────────
const savedSearchRouter = express.Router();

// One-click unsubscribe works without authentication
savedSearchRouter.get(
    '/unsubscribe/:token',
    [param('token').isString().trim().isLength({ min: 12, max: 64 })],
    validate,
    async (req, res) => {
        const { rows } = await pool.query(
            'UPDATE saved_searches SET is_active = false WHERE unsubscribe_token = $1 RETURNING id, name',
            [req.valid.token]
        );
        if (!rows.length) {
            return res.status(404).json({ success: false, error: 'Saved search alert link is invalid or expired.' });
        }
        return res.json({
            success: true,
            message: `You have been unsubscribed from "${rows[0].name}" alerts.`,
        });
    }
);

savedSearchRouter.use(authMiddleware);

savedSearchRouter.get('/', async (req, res) => {
    const { rows } = await pool.query(
        `SELECT id, name, filters, frequency, channels, is_active, last_notified_at, created_at
         FROM saved_searches
         WHERE user_id = $1
         ORDER BY created_at DESC`,
        [req.user.id]
    );
    return res.json({
        success: true,
        limit: MAX_SAVED_SEARCHES,
        count: rows.length,
        saved_searches: rows,
    });
});

savedSearchRouter.post(
    '/',
    [
        body('name').isString().trim().isLength({ min: 2, max: 100 }).withMessage('Alert name must be 2–100 characters'),
        body('filters').isObject().withMessage('filters object is required'),
        body('frequency').optional().isIn(['instant', 'daily']),
        body('channels').optional().isObject(),
    ],
    validate,
    async (req, res) => {
        const countRes = await pool.query(
            'SELECT COUNT(*)::int AS n FROM saved_searches WHERE user_id = $1 AND is_active = true',
            [req.user.id]
        );
        if ((countRes.rows[0]?.n || 0) >= MAX_SAVED_SEARCHES) {
            return res.status(409).json({
                success: false,
                code: 'SAVED_SEARCH_LIMIT_REACHED',
                error: `You can maintain up to ${MAX_SAVED_SEARCHES} active saved searches. Remove one to add another.`,
            });
        }

        const token = crypto.randomBytes(24).toString('hex');
        const { rows: [created] } = await pool.query(
            `INSERT INTO saved_searches (user_id, name, filters, frequency, channels, unsubscribe_token)
             VALUES ($1, $2, $3::jsonb, $4, $5::jsonb, $6)
             RETURNING id, name, filters, frequency, channels, is_active, unsubscribe_token, created_at`,
            [
                req.user.id,
                req.valid.name,
                JSON.stringify(req.valid.filters),
                req.valid.frequency || 'instant',
                JSON.stringify(req.valid.channels || { in_app: true, email: true }),
                token,
            ]
        );
        return res.status(201).json({ success: true, saved_search: created });
    }
);

savedSearchRouter.put(
    '/:id',
    [
        param('id').isInt({ min: 1 }).toInt(),
        body('name').optional().isString().trim().isLength({ min: 2, max: 100 }),
        body('frequency').optional().isIn(['instant', 'daily']),
        body('is_active').optional().isBoolean().toBoolean(),
    ],
    validate,
    async (req, res) => {
        const { rows: [updated] } = await pool.query(
            `UPDATE saved_searches
             SET name = COALESCE($1, name),
                 frequency = COALESCE($2, frequency),
                 is_active = COALESCE($3, is_active)
             WHERE id = $4 AND user_id = $5
             RETURNING id, name, filters, frequency, channels, is_active, updated_at`,
            [req.valid.name || null, req.valid.frequency || null, req.valid.is_active ?? null, req.valid.id, req.user.id]
        );
        if (!updated) return res.status(404).json({ success: false, error: 'Saved search not found' });
        return res.json({ success: true, saved_search: updated });
    }
);

savedSearchRouter.delete(
    '/:id',
    [param('id').isInt({ min: 1 }).toInt()],
    validate,
    async (req, res) => {
        const { rows } = await pool.query(
            'DELETE FROM saved_searches WHERE id = $1 AND user_id = $2 RETURNING id',
            [req.valid.id, req.user.id]
        );
        if (!rows.length) return res.status(404).json({ success: false, error: 'Saved search not found' });
        return res.json({ success: true });
    }
);

// ── 3. Report Suspicious Listing (/api/vehicles/:id/report) ───────────────────
const reportRouter = express.Router();
reportRouter.use(authMiddleware);

reportRouter.post(
    '/:id/report',
    [
        param('id').isInt({ min: 1 }).toInt(),
        body('reason').isIn(REPORT_REASONS).withMessage('Choose a valid report reason'),
        body('details').optional({ values: 'falsy' }).isString().trim().isLength({ max: 1000 }),
    ],
    validate,
    async (req, res) => {
        const vRes = await pool.query('SELECT id, owner_user_id FROM vehicles_3d WHERE id = $1', [req.valid.id]);
        if (!vRes.rows.length) {
            return res.status(404).json({ success: false, error: 'Vehicle not found' });
        }

        const openRes = await pool.query(
            `SELECT id FROM listing_reports
             WHERE vehicle_id = $1 AND reporter_user_id = $2 AND status = 'open'
             LIMIT 1`,
            [req.valid.id, req.user.id]
        );
        if (openRes.rows.length) {
            return res.status(409).json({
                success: false,
                code: 'DUPLICATE_OPEN_REPORT',
                error: 'You already have an open report for this listing under Admin review.',
            });
        }

        const { rows: [report] } = await pool.query(
            `INSERT INTO listing_reports (vehicle_id, reporter_user_id, reason, details, status)
             VALUES ($1, $2, $3, $4, 'open')
             RETURNING id, vehicle_id, reason, details, status, created_at`,
            [req.valid.id, req.user.id, req.valid.reason, req.valid.details || null]
        );

        await audit(req.user.id, 'listing.reported', 'vehicle_3d', req.valid.id, {
            report_id: report.id,
            reason: req.valid.reason,
        });

        return res.status(201).json({ success: true, report });
    }
);

module.exports = {
    MAX_SAVED_SEARCHES,
    REPORT_REASONS,
    matchSavedSearchesForVehicle,
    taxRouter,
    savedSearchRouter,
    reportRouter,
};
