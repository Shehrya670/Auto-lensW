/**
 * AutoLens B2B Dealer SaaS Sub-Router — mounted under /api/dealer
 * Covers FR-B2B-02, FR-B2B-04, FR-B2B-05 & UC-09, UC-10:
 *
 *   GET  /api/dealer/team                team members & subscription seat limit
 *   POST /api/dealer/team                add sales agent (enforces seat_limit)
 *   PUT  /api/dealer/team/:memberId      update/deactivate sales agent
 *   GET  /api/dealer/branding            current white-label settings & subscription entitlements
 *   PUT  /api/dealer/branding            save storefront details & white-label branding (tier-gated)
 *   GET  /api/dealer/telemetry           3D showroom engagement analytics (7d | 30d | 90d)
 */
const express = require('express');
const { body, param, query } = require('express-validator');
const pool = require('../db');
const { requireActiveDealer, audit } = require('../middleware/dealer');
const { validate } = require('../middleware/validate');
const { resolveDealerEntitlements } = require('./storefront');

const router = express.Router();

async function getDealerEntitlements(dealerId) {
    const { rows } = await pool.query(
        'SELECT tier, monthly_scan_quota, seat_limit, white_label_enabled, expires_at FROM dealer_subscriptions WHERE dealer_id = $1',
        [dealerId]
    ).catch(() => ({ rows: [] }));
    return resolveDealerEntitlements(rows[0] || null);
}

// ── Multi-User Team Seats Management (FR-B2B-02) ─────────────────────────────
router.get('/team', async (req, res) => {
    const [entitlements, membersRes] = await Promise.all([
        getDealerEntitlements(req.dealer.id),
        pool.query(
            `SELECT id, full_name, email, role, whatsapp_number, is_active, created_at
             FROM dealer_members
             WHERE dealer_id = $1
             ORDER BY (role = 'owner') DESC, created_at ASC`,
            [req.dealer.id]
        ),
    ]);
    const members = membersRes.rows || [];
    const activeCount = members.filter((m) => m.is_active).length;

    return res.json({
        success: true,
        entitlements,
        active_seats: activeCount,
        seat_limit: entitlements.seat_limit,
        members,
    });
});

router.post(
    '/team',
    requireActiveDealer,
    [
        body('full_name').isString().trim().isLength({ min: 2, max: 120 }).withMessage('Full name is required'),
        body('email').isEmail().normalizeEmail().withMessage('Valid email is required'),
        body('role').optional().isIn(['owner', 'sales_agent']),
        body('whatsapp_number').optional({ values: 'falsy' }).isString().trim().isLength({ max: 20 }),
    ],
    validate,
    async (req, res) => {
        const entitlements = await getDealerEntitlements(req.dealer.id);
        const countRes = await pool.query(
            'SELECT COUNT(*)::int AS n FROM dealer_members WHERE dealer_id = $1 AND is_active = true',
            [req.dealer.id]
        );
        const activeSeats = countRes.rows[0]?.n || 0;
        if (activeSeats >= entitlements.seat_limit) {
            return res.status(409).json({
                success: false,
                code: 'SEAT_LIMIT_REACHED',
                error: `Your ${entitlements.tier} plan supports up to ${entitlements.seat_limit} active team seats. Upgrade to add more agents.`,
            });
        }

        const { rows: [member] } = await pool.query(
            `INSERT INTO dealer_members (dealer_id, full_name, email, role, whatsapp_number, is_active)
             VALUES ($1, $2, $3, $4, $5, true)
             RETURNING id, full_name, email, role, whatsapp_number, is_active, created_at`,
            [
                req.dealer.id,
                req.valid.full_name,
                req.valid.email,
                req.valid.role || 'sales_agent',
                req.valid.whatsapp_number || null,
            ]
        );

        await audit(req.user.id, 'dealer.team_member_added', 'dealer', req.dealer.id, {
            member_id: member.id,
            role: member.role,
        });
        return res.status(201).json({ success: true, member });
    }
);

router.put(
    '/team/:memberId',
    requireActiveDealer,
    [
        param('memberId').isInt({ min: 1 }).toInt(),
        body('full_name').optional().isString().trim().isLength({ min: 2, max: 120 }),
        body('role').optional().isIn(['owner', 'sales_agent']),
        body('whatsapp_number').optional({ values: 'falsy' }).isString().trim().isLength({ max: 20 }),
        body('is_active').optional().isBoolean().toBoolean(),
    ],
    validate,
    async (req, res) => {
        const { rows: [updated] } = await pool.query(
            `UPDATE dealer_members
             SET full_name = COALESCE($1, full_name),
                 role = COALESCE($2, role),
                 whatsapp_number = COALESCE($3, whatsapp_number),
                 is_active = COALESCE($4, is_active)
             WHERE id = $5 AND dealer_id = $6
             RETURNING id, full_name, email, role, whatsapp_number, is_active, created_at`,
            [
                req.valid.full_name || null,
                req.valid.role || null,
                req.valid.whatsapp_number ?? null,
                req.valid.is_active ?? null,
                req.valid.memberId,
                req.dealer.id,
            ]
        );
        if (!updated) return res.status(404).json({ success: false, error: 'Team member not found' });
        await audit(req.user.id, 'dealer.team_member_updated', 'dealer', req.dealer.id, { member_id: updated.id });
        return res.json({ success: true, member: updated });
    }
);

// ── White-Label Branding & Virtual Storefront Settings (FR-B2B-05) ────────────
router.get('/branding', async (req, res) => {
    const [entitlements, dRes] = await Promise.all([
        getDealerEntitlements(req.dealer.id),
        pool.query(
            `SELECT slug, logo_url, banner_url, map_lat, map_lng, business_hours,
                    branded_plate_url, studio_theme, whatsapp_number
             FROM dealers WHERE id = $1`,
            [req.dealer.id]
        ),
    ]);
    return res.json({
        success: true,
        entitlements,
        branding: dRes.rows[0] || {},
    });
});

router.put(
    '/branding',
    requireActiveDealer,
    [
        body('logo_url').optional({ values: 'falsy' }).isString().trim().isLength({ max: 500 }),
        body('banner_url').optional({ values: 'falsy' }).isString().trim().isLength({ max: 500 }),
        body('branded_plate_url').optional({ values: 'falsy' }).isString().trim().isLength({ max: 500 }),
        body('studio_theme').optional().isIn(['autolens_forest', 'showroom_ivory', 'midnight_studio']),
        body('business_hours').optional({ values: 'falsy' }).isString().trim().isLength({ max: 200 }),
        body('whatsapp_number').optional({ values: 'falsy' }).isString().trim().isLength({ max: 20 }),
        body('map_lat').optional({ values: 'null' }).isFloat({ min: -90, max: 90 }).toFloat(),
        body('map_lng').optional({ values: 'null' }).isFloat({ min: -180, max: 180 }).toFloat(),
    ],
    validate,
    async (req, res) => {
        const entitlements = await getDealerEntitlements(req.dealer.id);
        const wantsWhiteLabel = Boolean(
            req.valid.logo_url ||
            req.valid.banner_url ||
            req.valid.branded_plate_url ||
            (req.valid.studio_theme && req.valid.studio_theme !== 'autolens_forest')
        );
        if (wantsWhiteLabel && !entitlements.white_label_enabled) {
            return res.status(403).json({
                success: false,
                code: 'WHITE_LABEL_UPGRADE_REQUIRED',
                error: 'White-label branding requires an active Pro or Enterprise dealership subscription.',
            });
        }

        const { rows: [updated] } = await pool.query(
            `UPDATE dealers
             SET logo_url = COALESCE($1, logo_url),
                 banner_url = COALESCE($2, banner_url),
                 branded_plate_url = COALESCE($3, branded_plate_url),
                 studio_theme = COALESCE($4, studio_theme),
                 business_hours = COALESCE($5, business_hours),
                 whatsapp_number = COALESCE($6, whatsapp_number),
                 map_lat = COALESCE($7, map_lat),
                 map_lng = COALESCE($8, map_lng)
             WHERE id = $9
             RETURNING slug, logo_url, banner_url, branded_plate_url, studio_theme, business_hours, whatsapp_number, map_lat, map_lng`,
            [
                req.valid.logo_url ?? null,
                req.valid.banner_url ?? null,
                req.valid.branded_plate_url ?? null,
                req.valid.studio_theme ?? null,
                req.valid.business_hours ?? null,
                req.valid.whatsapp_number ?? null,
                req.valid.map_lat ?? null,
                req.valid.map_lng ?? null,
                req.dealer.id,
            ]
        );

        await audit(req.user.id, 'dealer.branding_updated', 'dealer', req.dealer.id);
        return res.json({ success: true, entitlements, branding: updated });
    }
);

// ── 3D Showroom Buyer Engagement Telemetry (FR-B2B-04, UC-10) ────────────────
router.get(
    '/telemetry',
    [query('range').optional().isIn(['7d', '30d', '90d'])],
    validate,
    async (req, res) => {
        const range = req.valid.range || '30d';
        const days = range === '7d' ? 7 : range === '90d' ? 90 : 30;

        const [bySourceRes, summaryRes, topHotspotsRes] = await Promise.all([
            pool.query(
                `SELECT e.source, COUNT(*)::int AS views
                 FROM vehicle_telemetry_events e
                 JOIN vehicles_3d v ON v.id = e.vehicle_id
                 WHERE v.dealer_id = $1
                   AND e.event_type = 'view'
                   AND e.created_at >= now() - ($2::text || ' days')::interval
                 GROUP BY e.source
                 ORDER BY views DESC`,
                [req.dealer.id, days]
            ),
            pool.query(
                `SELECT
                   COUNT(*) FILTER (WHERE e.event_type = 'view')::int AS total_views,
                   COUNT(*) FILTER (WHERE e.event_type = 'interior_toggle')::int AS interior_toggles,
                   COUNT(*) FILTER (WHERE e.event_type = 'voiceover_play')::int AS voiceover_plays,
                   COUNT(*) FILTER (WHERE e.event_type = 'whatsapp_click')::int AS whatsapp_clicks,
                   COUNT(*) FILTER (WHERE e.event_type = 'call_click')::int AS call_clicks,
                   COALESCE(ROUND(AVG(e.duration_sec) FILTER (WHERE e.event_type = 'dwell')), 0)::int AS avg_dwell_sec
                 FROM vehicle_telemetry_events e
                 JOIN vehicles_3d v ON v.id = e.vehicle_id
                 WHERE v.dealer_id = $1
                   AND e.created_at >= now() - ($2::text || ' days')::interval`,
                [req.dealer.id, days]
            ),
            pool.query(
                `SELECT h.id, h.title, h.hotspot_type, COUNT(e.id)::int AS clicks
                 FROM vehicle_telemetry_events e
                 JOIN vehicle_hotspots h ON h.id = e.hotspot_id
                 JOIN vehicles_3d v ON v.id = e.vehicle_id
                 WHERE v.dealer_id = $1
                   AND e.event_type = 'hotspot_click'
                   AND e.created_at >= now() - ($2::text || ' days')::interval
                 GROUP BY h.id, h.title, h.hotspot_type
                 ORDER BY clicks DESC
                 LIMIT 8`,
                [req.dealer.id, days]
            ),
        ]);

        const s = summaryRes.rows[0] || {
            total_views: 0,
            interior_toggles: 0,
            voiceover_plays: 0,
            whatsapp_clicks: 0,
            call_clicks: 0,
            avg_dwell_sec: 0,
        };
        const pct = (n, d) => (d > 0 ? Math.round((n / d) * 1000) / 10 : 0);

        return res.json({
            success: true,
            range,
            summary: {
                total_views: Number(s.total_views || 0),
                avg_dwell_sec: Number(s.avg_dwell_sec || 0),
                interior_toggle_rate_pct: pct(Number(s.interior_toggles || 0), Number(s.total_views || 0)),
                voiceover_play_rate_pct: pct(Number(s.voiceover_plays || 0), Number(s.total_views || 0)),
                whatsapp_clicks: Number(s.whatsapp_clicks || 0),
                whatsapp_conversion_pct: pct(Number(s.whatsapp_clicks || 0), Number(s.total_views || 0)),
                call_clicks: Number(s.call_clicks || 0),
            },
            views_by_source: (bySourceRes.rows || []).map((r) => ({ source: r.source, views: Number(r.views) })),
            top_hotspots: (topHotspotsRes.rows || []).map((r) => ({
                id: r.id,
                title: r.title,
                hotspot_type: r.hotspot_type,
                clicks: Number(r.clicks),
            })),
        });
    }
);

module.exports = router;
