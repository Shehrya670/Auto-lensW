/**
 * AutoLens Platform Admin Moderation & Governance API — /api/admin
 * Covers FR-ADM-01, FR-ADM-02, FR-ADM-03 & UC-13, UC-14.
 *
 * Strictly guarded by authMiddleware + authorize('admin').
 * Every mutation writes an immutable entry to audit_logs.
 */
const express = require('express');
const { body, param, query } = require('express-validator');
const pool = require('../db');
const { authMiddleware, authorize } = require('../middleware/auth');
const { audit, notify } = require('../middleware/dealer');
const { validate } = require('../middleware/validate');
const { createSignedVaultUrl } = require('../services/verificationService');
const { VALID_PROVINCES, VALID_REG_TYPES } = require('../services/taxEstimator');

const router = express.Router();
router.use(authMiddleware, authorize('admin'));

// ── 1. Overview & Prioritized Needs Attention Queue ──────────────────────────
router.get('/overview', async (_req, res) => {
    const [countsRes, pendingDealers, openDisputes, openReports, flaggedVehicles] = await Promise.all([
        pool.query(`
            SELECT
              (SELECT COUNT(*)::int FROM dealers WHERE verification_status = 'pending') AS pending_dealers,
              (SELECT COUNT(*)::int FROM vehicles_3d WHERE verification_status IN ('under_review', 'flagged')) AS flagged_vehicles,
              (SELECT COUNT(*)::int FROM defect_disputes WHERE status = 'open') AS open_disputes,
              (SELECT COUNT(*)::int FROM listing_reports WHERE status = 'open') AS open_reports,
              (SELECT COUNT(*)::int FROM users WHERE is_active = true) AS active_users,
              (SELECT COUNT(*)::int FROM vehicles_3d WHERE status = 'published') AS live_3d_vehicles
        `),
        pool.query(
            `SELECT id, business_name, slug, city, dealership_type, verification_status, created_at
             FROM dealers WHERE verification_status = 'pending' ORDER BY created_at ASC LIMIT 20`
        ),
        pool.query(
            `SELECT dd.id, dd.defect_id, dd.vehicle_id, dd.reason, dd.status, dd.created_at,
                    d.panel_zone, d.defect_type, d.severity, v.title AS vehicle_title, v.slug AS vehicle_slug
             FROM defect_disputes dd
             JOIN vehicle_defects d ON d.id = dd.defect_id
             JOIN vehicles_3d v ON v.id = dd.vehicle_id
             WHERE dd.status = 'open'
             ORDER BY dd.created_at ASC LIMIT 20`
        ),
        pool.query(
            `SELECT r.id, r.vehicle_id, r.reason, r.details, r.status, r.created_at,
                    v.title AS vehicle_title, v.slug AS vehicle_slug
             FROM listing_reports r
             JOIN vehicles_3d v ON v.id = r.vehicle_id
             WHERE r.status = 'open'
             ORDER BY r.created_at ASC LIMIT 20`
        ),
        pool.query(
            `SELECT id, slug, title, city, verification_status, trim_verification_status, updated_at
             FROM vehicles_3d
             WHERE verification_status IN ('under_review', 'flagged')
             ORDER BY (verification_status = 'flagged') DESC, updated_at ASC LIMIT 20`
        ),
    ]);

    return res.json({
        success: true,
        counts: countsRes.rows[0] || {},
        queue: {
            pending_dealers: pendingDealers.rows || [],
            open_disputes: openDisputes.rows || [],
            open_reports: openReports.rows || [],
            flagged_vehicles: flaggedVehicles.rows || [],
        },
    });
});

// ── 2. Dealership Verification & Moderation (FR-ADM-01, UC-13) ───────────────
router.get(
    '/dealers',
    [query('status').optional().isIn(['pending', 'verified', 'rejected', 'suspended'])],
    validate,
    async (req, res) => {
        const params = [];
        const where = req.valid.status ? (params.push(req.valid.status), 'WHERE d.verification_status = $1') : '';
        const { rows } = await pool.query(
            `SELECT d.id, d.business_name, d.slug, d.owner_name, d.city, d.phone, d.email,
                    d.dealership_type, d.verification_status, d.verification_notes, d.verified_at, d.created_at
             FROM dealers d ${where}
             ORDER BY (d.verification_status = 'pending') DESC, d.created_at DESC
             LIMIT 100`,
            params
        );
        return res.json({ success: true, dealers: rows });
    }
);

router.post(
    '/dealers/:id/moderate',
    [
        param('id').isInt({ min: 1 }).toInt(),
        body('action').isIn(['approve', 'reject', 'suspend', 'revoke']).withMessage('Invalid moderation action'),
        body('notes').optional({ values: 'falsy' }).isString().trim().isLength({ max: 1000 }),
    ],
    validate,
    async (req, res) => {
        const { id, action, notes } = req.valid;
        if (['reject', 'suspend', 'revoke'].includes(action) && (!notes || notes.length < 5)) {
            return res.status(400).json({
                success: false,
                code: 'MANDATORY_NOTES_REQUIRED',
                error: `Moderation notes (min 5 characters) are mandatory when performing "${action}".`,
            });
        }

        const statusMap = {
            approve: 'verified',
            reject: 'rejected',
            suspend: 'suspended',
            revoke: 'rejected',
        };
        const nextStatus = statusMap[action];

        const { rows } = await pool.query(
            `UPDATE dealers
             SET verification_status = $1,
                 verification_notes = $2,
                 verified_at = CASE WHEN $1 = 'verified' THEN now() ELSE verified_at END
             WHERE id = $3
             RETURNING id, owner_user_id, business_name, slug, verification_status, verification_notes, verified_at`,
            [nextStatus, notes || 'Approved by AutoLens Moderation.', id]
        );
        if (!rows.length) return res.status(404).json({ success: false, error: 'Dealership not found' });
        const dealer = rows[0];

        // Immediately hide public 3D vehicles when suspended/revoked
        if (action === 'suspend' || action === 'revoke') {
            await pool.query(
                `UPDATE vehicles_3d SET status = 'paused' WHERE dealer_id = $1 AND status = 'published'`,
                [dealer.id]
            );
        }

        if (dealer.owner_user_id) {
            await notify(
                dealer.owner_user_id,
                `Dealership ${nextStatus}`,
                `${dealer.business_name} status updated to ${nextStatus}. ${notes || ''}`.trim(),
                '/dealer/profile'
            );
        }

        await audit(req.user.id, `admin.dealer_${action}`, 'dealer', dealer.id, {
            next_status: nextStatus,
            notes: notes || null,
        });

        return res.json({ success: true, dealer });
    }
);

// ── 3. Private Vault Document Signed URL, MTMIS, Disputes & Reports (FR-ADM-02) ──
router.get(
    '/documents/:docId/signed-url',
    [param('docId').isInt({ min: 1 }).toInt()],
    validate,
    async (req, res) => {
        const { rows } = await pool.query(
            'SELECT id, vehicle_id, doc_type, vault_storage_key FROM vehicle_documents WHERE id = $1',
            [req.valid.docId]
        );
        if (!rows.length) return res.status(404).json({ success: false, error: 'Document not found' });

        const doc = rows[0];
        const signed = createSignedVaultUrl(doc.vault_storage_key, { ttlSeconds: 600 });
        await audit(req.user.id, 'admin.vault_document_viewed', 'vehicle_3d', doc.vehicle_id, {
            document_id: doc.id,
            doc_type: doc.doc_type,
            ttl_seconds: signed.ttl_seconds,
        });

        return res.json({
            success: true,
            document_id: doc.id,
            doc_type: doc.doc_type,
            ...signed,
        });
    }
);

router.post(
    '/excise/:vehicleId/confirm-mtmis',
    [
        param('vehicleId').isInt({ min: 1 }).toInt(),
        body('mtmis_status').isIn(['mtmis_confirmed', 'mismatch']),
        body('notes').isString().trim().isLength({ min: 5, max: 500 }).withMessage('Verification notes are required'),
    ],
    validate,
    async (req, res) => {
        const { rows } = await pool.query(
            `UPDATE excise_verifications
             SET mtmis_status = $1, mtmis_notes = $2, verified_at = now()
             WHERE vehicle_id = $3
             RETURNING *`,
            [req.valid.mtmis_status, req.valid.notes, req.valid.vehicleId]
        );
        if (!rows.length) return res.status(404).json({ success: false, error: 'Excise record not found' });

        const vStatus = req.valid.mtmis_status === 'mtmis_confirmed' ? 'verified' : 'flagged';
        await pool.query(
            `UPDATE vehicles_3d
             SET verification_status = $1,
                 verification_summary = verification_summary || $2::jsonb
             WHERE id = $3`,
            [vStatus, JSON.stringify({ excise_mtmis_status: req.valid.mtmis_status }), req.valid.vehicleId]
        );

        await audit(req.user.id, 'admin.mtmis_updated', 'vehicle_3d', req.valid.vehicleId, {
            mtmis_status: req.valid.mtmis_status,
            notes: req.valid.notes,
        });

        return res.json({ success: true, excise: rows[0], vehicle_verification_status: vStatus });
    }
);

router.post(
    '/disputes/:disputeId/resolve',
    [
        param('disputeId').isInt({ min: 1 }).toInt(),
        body('decision').isIn(['upheld', 'removed']),
        body('resolution_notes').isString().trim().isLength({ min: 5, max: 1000 }).withMessage('Resolution notes are required'),
    ],
    validate,
    async (req, res) => {
        const { rows } = await pool.query(
            `UPDATE defect_disputes
             SET status = $1, resolved_by = $2, resolution_notes = $3, resolved_at = now()
             WHERE id = $4 AND status = 'open'
             RETURNING *`,
            [req.valid.decision, req.user.id, req.valid.resolution_notes, req.valid.disputeId]
        );
        if (!rows.length) return res.status(404).json({ success: false, error: 'Open dispute not found' });
        const dispute = rows[0];

        if (req.valid.decision === 'removed') {
            await pool.query('UPDATE vehicle_defects SET is_dismissed = true WHERE id = $1', [dispute.defect_id]);
        }

        await notify(
            dispute.seller_user_id,
            `CV Defect Dispute ${req.valid.decision === 'removed' ? 'Approved (Removed)' : 'Upheld'}`,
            req.valid.resolution_notes,
            '/capture'
        );

        await audit(req.user.id, `admin.dispute_${req.valid.decision}`, 'vehicle_3d', dispute.vehicle_id, {
            dispute_id: dispute.id,
            defect_id: dispute.defect_id,
        });

        return res.json({ success: true, dispute });
    }
);

router.post(
    '/reports/:reportId/resolve',
    [
        param('reportId').isInt({ min: 1 }).toInt(),
        body('decision').isIn(['resolved', 'dismissed']),
        body('resolution_notes').isString().trim().isLength({ min: 5, max: 1000 }),
        body('flag_listing').optional().isBoolean().toBoolean(),
    ],
    validate,
    async (req, res) => {
        const { rows } = await pool.query(
            `UPDATE listing_reports
             SET status = $1, resolved_by = $2, resolution_notes = $3, resolved_at = now()
             WHERE id = $4 AND status = 'open'
             RETURNING *`,
            [req.valid.decision, req.user.id, req.valid.resolution_notes, req.valid.reportId]
        );
        if (!rows.length) return res.status(404).json({ success: false, error: 'Open report not found' });
        const report = rows[0];

        if (req.valid.decision === 'resolved' && req.valid.flag_listing) {
            await pool.query(
                `UPDATE vehicles_3d SET status = 'paused', verification_status = 'flagged' WHERE id = $1`,
                [report.vehicle_id]
            );
        }

        await audit(req.user.id, `admin.report_${req.valid.decision}`, 'vehicle_3d', report.vehicle_id, {
            report_id: report.id,
            flag_listing: Boolean(req.valid.flag_listing),
        });

        return res.json({ success: true, report });
    }
);

// ── 4. User Management (with Self-Lockout & Last-Admin Guards) ───────────────
router.get('/users', async (_req, res) => {
    const { rows } = await pool.query(
        `SELECT id, name, email, phone, user_type, is_active, created_at
         FROM users ORDER BY created_at DESC LIMIT 100`
    );
    return res.json({ success: true, users: rows });
});

router.put(
    '/users/:id',
    [
        param('id').isInt({ min: 1 }).toInt(),
        body('user_type').optional().isIn(['buyer', 'seller', 'dealer', 'admin']),
        body('is_active').optional().isBoolean().toBoolean(),
    ],
    validate,
    async (req, res) => {
        const targetId = req.valid.id;
        const targetRes = await pool.query(
            'SELECT id, email, user_type, is_active FROM users WHERE id = $1',
            [targetId]
        );
        if (!targetRes.rows.length) return res.status(404).json({ success: false, error: 'User not found' });
        const target = targetRes.rows[0];

        const nextRole = req.valid.user_type || target.user_type;
        const nextActive = req.valid.is_active !== undefined ? req.valid.is_active : target.is_active;

        // Guard 1: Prevent admin self-demotion or self-suspension
        if (Number(targetId) === Number(req.user.id) && (nextRole !== 'admin' || !nextActive)) {
            return res.status(400).json({
                success: false,
                code: 'SELF_LOCKOUT_BLOCKED',
                error: 'Admins cannot demote or suspend their own account.',
            });
        }

        // Guard 2: Prevent removing or suspending the last remaining active Platform Admin
        if (target.user_type === 'admin' && target.is_active && (nextRole !== 'admin' || !nextActive)) {
            const adminCountRes = await pool.query(
                `SELECT COUNT(*)::int AS n FROM users WHERE user_type = 'admin' AND is_active = true`
            );
            if ((adminCountRes.rows[0]?.n || 0) <= 1) {
                return res.status(409).json({
                    success: false,
                    code: 'LAST_ADMIN_PROTECTED',
                    error: 'Cannot demote or suspend the last active Platform Admin.',
                });
            }
        }

        const { rows: [updated] } = await pool.query(
            `UPDATE users
             SET user_type = $1,
                 is_active = $2,
                 token_version = COALESCE(token_version, 0) + 1
             WHERE id = $3
             RETURNING id, name, email, user_type, is_active`,
            [nextRole, nextActive, targetId]
        );

        await audit(req.user.id, 'admin.user_updated', 'user', targetId, {
            from_role: target.user_type,
            to_role: nextRole,
            is_active: nextActive,
        });

        return res.json({ success: true, user: updated });
    }
);

// ── 5. Dynamic Catalog Taxonomy & Provincial Tax Schedules (FR-ADM-03) ───────
router.get('/taxonomy/brands', async (_req, res) => {
    const { rows } = await pool.query('SELECT id, name, slug, country, is_active FROM car_brands ORDER BY name ASC');
    return res.json({ success: true, brands: rows });
});

router.post(
    '/taxonomy/brands',
    [
        body('name').isString().trim().isLength({ min: 2, max: 80 }),
        body('country').optional({ values: 'falsy' }).isString().trim().isLength({ max: 60 }),
    ],
    validate,
    async (req, res) => {
        const slug = req.valid.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
        const { rows: [brand] } = await pool.query(
            `INSERT INTO car_brands (name, slug, country, is_active) VALUES ($1, $2, $3, true) RETURNING *`,
            [req.valid.name, slug, req.valid.country || null]
        );
        await audit(req.user.id, 'admin.brand_created', 'car_brand', brand.id, { name: brand.name });
        return res.status(201).json({ success: true, brand });
    }
);

router.delete(
    '/taxonomy/brands/:id',
    [param('id').isInt({ min: 1 }).toInt()],
    validate,
    async (req, res) => {
        const refRes = await pool.query('SELECT COUNT(*)::int AS n FROM car_models WHERE brand_id = $1', [req.valid.id]);
        if ((refRes.rows[0]?.n || 0) > 0) {
            // Deactivate instead of hard-deleting when referenced (FR-ADM-03)
            const { rows } = await pool.query(
                'UPDATE car_brands SET is_active = false WHERE id = $1 RETURNING id, name, is_active',
                [req.valid.id]
            );
            if (!rows.length) return res.status(404).json({ success: false, error: 'Brand not found' });
            await audit(req.user.id, 'admin.brand_deactivated', 'car_brand', req.valid.id);
            return res.json({ success: true, mode: 'deactivated', brand: rows[0] });
        }
        const { rows } = await pool.query('DELETE FROM car_brands WHERE id = $1 RETURNING id', [req.valid.id]);
        if (!rows.length) return res.status(404).json({ success: false, error: 'Brand not found' });
        await audit(req.user.id, 'admin.brand_deleted', 'car_brand', req.valid.id);
        return res.json({ success: true, mode: 'deleted' });
    }
);

router.get('/tax-schedules', async (_req, res) => {
    const { rows } = await pool.query(
        'SELECT * FROM provincial_tax_schedules ORDER BY province, reg_type, min_cc ASC'
    );
    return res.json({ success: true, schedules: rows });
});

router.post(
    '/tax-schedules',
    [
        body('province').isIn(VALID_PROVINCES),
        body('reg_type').isIn(VALID_REG_TYPES),
        body('min_cc').isInt({ min: 0 }).toInt(),
        body('max_cc').isInt({ min: 1 }).toInt(),
        body('registration_fee').isInt({ min: 0 }).toInt(),
        body('wht_filer').isInt({ min: 0 }).toInt(),
        body('wht_non_filer').isInt({ min: 0 }).toInt(),
        body('token_tax_annual').isInt({ min: 0 }).toInt(),
        body('source_note').optional({ values: 'falsy' }).isString().trim().isLength({ max: 240 }),
    ],
    validate,
    async (req, res) => {
        const v = req.valid;
        const { rows: [created] } = await pool.query(
            `INSERT INTO provincial_tax_schedules
                (province, reg_type, min_cc, max_cc, registration_fee, wht_filer, wht_non_filer, token_tax_annual, source_note)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
             RETURNING *`,
            [v.province, v.reg_type, v.min_cc, v.max_cc, v.registration_fee, v.wht_filer, v.wht_non_filer, v.token_tax_annual, v.source_note || null]
        );
        await audit(req.user.id, 'admin.tax_schedule_created', 'tax_schedule', created.id, { province: v.province });
        return res.status(201).json({ success: true, schedule: created });
    }
);

router.put(
    '/tax-schedules/:id',
    [
        param('id').isInt({ min: 1 }).toInt(),
        body('registration_fee').optional().isInt({ min: 0 }).toInt(),
        body('wht_filer').optional().isInt({ min: 0 }).toInt(),
        body('wht_non_filer').optional().isInt({ min: 0 }).toInt(),
        body('token_tax_annual').optional().isInt({ min: 0 }).toInt(),
        body('is_active').optional().isBoolean().toBoolean(),
    ],
    validate,
    async (req, res) => {
        const { rows: [updated] } = await pool.query(
            `UPDATE provincial_tax_schedules
             SET registration_fee = COALESCE($1, registration_fee),
                 wht_filer = COALESCE($2, wht_filer),
                 wht_non_filer = COALESCE($3, wht_non_filer),
                 token_tax_annual = COALESCE($4, token_tax_annual),
                 is_active = COALESCE($5, is_active)
             WHERE id = $6
             RETURNING *`,
            [
                req.valid.registration_fee ?? null,
                req.valid.wht_filer ?? null,
                req.valid.wht_non_filer ?? null,
                req.valid.token_tax_annual ?? null,
                req.valid.is_active ?? null,
                req.valid.id,
            ]
        );
        if (!updated) return res.status(404).json({ success: false, error: 'Tax schedule not found' });
        await audit(req.user.id, 'admin.tax_schedule_updated', 'tax_schedule', updated.id);
        return res.json({ success: true, schedule: updated });
    }
);

// ── 6. Read-Only Paginated Audit Log Viewer ──────────────────────────────────
router.get(
    '/audit',
    [
        query('page').optional().isInt({ min: 1, max: 500 }).toInt(),
        query('limit').optional().isInt({ min: 1, max: 100 }).toInt(),
        query('action').optional({ values: 'falsy' }).isString().trim().isLength({ max: 80 }),
    ],
    validate,
    async (req, res) => {
        const page = req.valid.page || 1;
        const limit = req.valid.limit || 25;
        const offset = (page - 1) * limit;
        const params = [];
        const where = req.valid.action ? (params.push(`${req.valid.action}%`), 'WHERE a.action ILIKE $1') : '';

        const countRes = await pool.query(`SELECT COUNT(*)::int AS total FROM audit_logs a ${where}`, params);
        const listRes = await pool.query(
            `SELECT a.id, a.actor_user_id, u.email AS actor_email, a.action, a.entity_type, a.entity_id, a.metadata AS meta, a.created_at
             FROM audit_logs a
             LEFT JOIN users u ON u.id = a.actor_user_id
             ${where}
             ORDER BY a.created_at DESC, a.id DESC
             LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
            [...params, limit, offset]
        );

        const total = countRes.rows[0]?.total || 0;
        return res.json({
            success: true,
            page,
            limit,
            total,
            total_pages: Math.max(1, Math.ceil(total / limit)),
            entries: listRes.rows || [],
        });
    }
);

// ── 7. Admin MLOps KPI Dashboard, Active-Learning Export, KYC & Settings ─────
router.get('/kpis', async (_req, res) => {
    const [kpiRes, telRes] = await Promise.all([
        pool.query(`
            SELECT
              (SELECT COUNT(*)::int FROM vehicles_3d WHERE status = 'published') AS live_3d_cars,
              (SELECT COUNT(*)::int FROM vehicles_3d WHERE status = 'published' AND verification_status = 'verified') AS verified_live_cars,
              (SELECT COUNT(*)::int FROM vehicles_3d WHERE verification_status = 'flagged') AS flagged_cars,
              (SELECT COUNT(*)::int FROM seller_kyc_submissions WHERE status = 'pending') AS pending_kyc,
              (SELECT COALESCE(AVG(EXTRACT(EPOCH FROM (updated_at - created_at))), 0)::int FROM processing_jobs WHERE status = 'completed') AS avg_sla_sec
        `),
        pool.query(`
            SELECT
              COUNT(*) FILTER (WHERE event_type = 'mode_3d_loaded')::int AS mode_3d_loaded,
              COUNT(*) FILTER (WHERE event_type = 'mode_3d_fallback')::int AS mode_3d_fallback
            FROM vehicle_telemetry_events
        `).catch(() => ({ rows: [{ mode_3d_loaded: 0, mode_3d_fallback: 0 }] })),
    ]);
    const k = kpiRes.rows[0] || {};
    const t = telRes.rows[0] || {};
    const live = Number(k.live_3d_cars || 0);
    const verPct = live > 0 ? Math.round((Number(k.verified_live_cars || 0) / live) * 100) : 0;
    const total3d = Number(t.mode_3d_loaded || 0) + Number(t.mode_3d_fallback || 0);
    const fallbackPct = total3d > 0 ? Math.round((Number(t.mode_3d_fallback || 0) / total3d) * 100) : 0;

    return res.json({
        success: true,
        kpis: {
            ...k,
            verified_ratio_pct: verPct,
            mode_3d_loaded: Number(t.mode_3d_loaded || 0),
            mode_3d_fallback: Number(t.mode_3d_fallback || 0),
            fallback_ratio_pct: fallbackPct,
        },
    });
});

router.get('/ml-export', async (req, res) => {
    const [disputesRes, trimsRes] = await Promise.all([
        pool.query(
            `SELECT dd.id, dd.defect_id, dd.vehicle_id, dd.status AS label_decision, dd.resolution_notes,
                    d.panel_zone, d.defect_type, d.severity, d.confidence, d.frame_angle, d.x_pct, d.y_pct
             FROM defect_disputes dd
             JOIN vehicle_defects d ON d.id = dd.defect_id
             WHERE dd.status IN ('upheld', 'removed')
             ORDER BY dd.resolved_at DESC NULLS LAST LIMIT 500`
        ),
        pool.query(
            `SELECT id AS vehicle_id, make, model, variant_name, model_year, cv_predicted_variant, cv_trim_confidence, trim_verification_status
             FROM vehicles_3d WHERE cv_predicted_variant IS NOT NULL LIMIT 500`
        ),
    ]);
    await audit(req.user.id, 'admin.ml_export_downloaded', 'ml_dataset', 0, {
        disputes: disputesRes.rows.length,
        trims: trimsRes.rows.length,
    });
    return res.json({
        success: true,
        exported_at: new Date().toISOString(),
        schema_version: 'autolens-active-learning-v1',
        defect_disputes: disputesRes.rows,
        trim_records: trimsRes.rows,
    });
});

router.get('/kyc', async (_req, res) => {
    const { rows } = await pool.query(
        `SELECT k.id, k.user_id, u.name AS account_name, u.email, k.cnic_masked, k.full_name_on_cnic, k.status, k.admin_notes, k.created_at
         FROM seller_kyc_submissions k
         JOIN users u ON u.id = k.user_id
         ORDER BY (k.status = 'pending') DESC, k.created_at ASC LIMIT 100`
    );
    return res.json({ success: true, submissions: rows });
});

router.post(
    '/kyc/:id/review',
    [
        param('id').isInt({ min: 1 }).toInt(),
        body('decision').isIn(['verified', 'rejected']),
        body('notes').optional({ values: 'falsy' }).isString().trim().isLength({ max: 500 }),
    ],
    validate,
    async (req, res) => {
        const { rows } = await pool.query(
            `UPDATE seller_kyc_submissions
             SET status = $1, admin_notes = $2, reviewed_by = $3, reviewed_at = now()
             WHERE id = $4
             RETURNING id, user_id, full_name_on_cnic, cnic_masked, status`,
            [req.valid.decision, req.valid.notes || null, req.user.id, req.valid.id]
        );
        if (!rows.length) return res.status(404).json({ success: false, error: 'KYC submission not found' });
        const sub = rows[0];
        await pool.query('UPDATE users SET kyc_status = $1 WHERE id = $2', [req.valid.decision, sub.user_id]);
        await notify(
            sub.user_id,
            `Identity Verification ${req.valid.decision === 'verified' ? 'Approved' : 'Updated'}`,
            req.valid.decision === 'verified'
                ? 'Your account now carries the ID-Verified Seller badge.'
                : `KYC review update: ${req.valid.notes || 'Please re-submit clearer details.'}`,
            '/buyer/profile'
        );
        await audit(req.user.id, `admin.kyc_${req.valid.decision}`, 'user', sub.user_id, { kyc_id: sub.id });
        return res.json({ success: true, submission: sub });
    }
);

router.get('/settings/free-launch', async (_req, res) => {
    const { rows } = await pool.query("SELECT setting_value FROM platform_settings WHERE setting_key = 'free_launch_mode'");
    const enabled = rows[0]?.setting_value?.enabled !== false;
    return res.json({ success: true, free_launch_mode: enabled });
});

router.put('/settings/free-launch', [body('enabled').isBoolean().toBoolean()], validate, async (req, res) => {
    await pool.query(
        `INSERT INTO platform_settings (setting_key, setting_value, updated_by, updated_at)
         VALUES ('free_launch_mode', $1::jsonb, $2, now())
         ON CONFLICT (setting_key) DO UPDATE SET setting_value = EXCLUDED.setting_value, updated_by = EXCLUDED.updated_by, updated_at = now()`,
        [JSON.stringify({ enabled: req.valid.enabled }), req.user.id]
    );
    process.env.FREE_LAUNCH_MODE = String(req.valid.enabled);
    await audit(req.user.id, 'admin.free_launch_toggled', 'platform_settings', 0, { enabled: req.valid.enabled });
    return res.json({ success: true, free_launch_mode: req.valid.enabled });
});

router.get('/finance-presets', async (_req, res) => {
    const { rows } = await pool.query('SELECT * FROM finance_rate_presets ORDER BY id ASC');
    return res.json({ success: true, presets: rows });
});

router.post(
    '/finance-presets',
    [
        body('bank_label').isString().trim().isLength({ min: 2, max: 80 }),
        body('financing_type').isIn(['conventional', 'islamic_ijarah', 'islamic_murabaha']),
        body('annual_rate_pct').isFloat({ min: 0, max: 60 }).toFloat(),
        body('min_down_pct').optional().isInt({ min: 10, max: 70 }).toInt(),
        body('max_tenure_yrs').optional().isInt({ min: 1, max: 7 }).toInt(),
    ],
    validate,
    async (req, res) => {
        const { rows: [created] } = await pool.query(
            `INSERT INTO finance_rate_presets (bank_label, financing_type, annual_rate_pct, min_down_pct, max_tenure_yrs)
             VALUES ($1, $2, $3, $4, $5) RETURNING *`,
            [req.valid.bank_label, req.valid.financing_type, req.valid.annual_rate_pct, req.valid.min_down_pct || 20, req.valid.max_tenure_yrs || 7]
        );
        return res.status(201).json({ success: true, preset: created });
    }
);

module.exports = router;
