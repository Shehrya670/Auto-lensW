/**
 * AutoLens v2.0 Wave C ([EDGE]) & Wave E ([SCALE] Clean Adapter Stubs):
 *   - historyAndInspectionRouter -> /api/v2/vehicles
 *   - valuationRouter            -> /api/valuation
 *   - dealerReviewsRouter        -> /api/dealers
 *   - accountSecurityRouter      -> /api/auth
 *   - scaleStubsRouter           -> /api/stubs   (Escrow, Sale Agreement, C2B Reverse Auction, Bank Pre-Qual, Insurance)
 */
const express = require('express');
const { body, param } = require('express-validator');
const pool = require('../db');
const { authMiddleware, authorize } = require('../middleware/auth');
const { audit } = require('../middleware/dealer');
const { validate } = require('../middleware/validate');

// ── 1. Vehicle History Timeline, Maintenance & 200-Pt Inspection ─────────────
const historyAndInspectionRouter = express.Router();
historyAndInspectionRouter.use(authMiddleware);

historyAndInspectionRouter.get('/:id/history', [param('id').isInt({ min: 1 }).toInt()], validate, async (req, res) => {
    const vRes = await pool.query('SELECT id, model_year, mileage_km, city, registration_status, owner_count, usage_declaration, published_at, created_at FROM vehicles_3d WHERE id = $1', [req.valid.id]);
    if (!vRes.rows.length) return res.status(404).json({ success: false, error: 'Vehicle not found' });
    const v = vRes.rows[0];

    const [eventsRes, maintRes, priceRes, auditRes] = await Promise.all([
        pool.query('SELECT * FROM vehicle_history_events WHERE vehicle_id = $1 ORDER BY COALESCE(event_date, created_at::date) ASC, id ASC', [v.id]),
        pool.query('SELECT * FROM vehicle_maintenance_logs WHERE vehicle_id = $1 ORDER BY service_date DESC', [v.id]),
        pool.query('SELECT old_price, new_price, drop_pct, changed_at FROM vehicle_price_history WHERE vehicle_id = $1 ORDER BY changed_at DESC', [v.id]),
        pool.query('SELECT field_name, old_value, new_value, flagged, created_at FROM listing_audit_events WHERE vehicle_id = $1 ORDER BY created_at DESC LIMIT 20', [v.id]),
    ]);

    // Build chronological odometer checkpoints & detect rollbacks
    const odometerPoints = [
        ...(eventsRes.rows || []).filter((e) => e.mileage_km != null).map((e) => ({ date: e.event_date, mileage_km: Number(e.mileage_km), label: e.title })),
        ...(maintRes.rows || []).filter((m) => m.mileage_km != null).map((m) => ({ date: m.service_date, mileage_km: Number(m.mileage_km), label: m.category })),
    ].sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
    if (v.mileage_km != null) {
        odometerPoints.push({ date: new Date().toISOString().slice(0, 10), mileage_km: Number(v.mileage_km), label: 'Current Listing' });
    }
    let rollbackDetected = false;
    for (let i = 1; i < odometerPoints.length; i += 1) {
        if (odometerPoints[i].mileage_km < odometerPoints[i - 1].mileage_km) {
            rollbackDetected = true;
            odometerPoints[i].rollback_flag = true;
        }
    }

    const daysOnMarket = v.published_at
        ? Math.max(0, Math.floor((Date.now() - new Date(v.published_at).getTime()) / 86400000))
        : 0;

    return res.json({
        success: true,
        vehicle_id: v.id,
        days_on_market: daysOnMarket,
        owner_count: v.owner_count,
        usage_declaration: v.usage_declaration,
        events: eventsRes.rows,
        maintenance_logs: maintRes.rows,
        price_history: priceRes.rows.map((p) => ({
            ...p,
            old_price: Number(p.old_price),
            new_price: Number(p.new_price),
            drop_pct: p.drop_pct !== null ? Number(p.drop_pct) : null,
        })),
        edit_audit: auditRes.rows,
        odometer_graph: odometerPoints,
        rollback_detected: rollbackDetected,
    });
});

historyAndInspectionRouter.post(
    '/:id/maintenance',
    [
        param('id').isInt({ min: 1 }).toInt(),
        body('service_date').isISO8601(),
        body('mileage_km').optional({ values: 'null' }).isInt({ min: 0, max: 2_000_000 }).toInt(),
        body('category').isString().trim().isLength({ min: 2, max: 40 }),
        body('notes').optional({ values: 'falsy' }).isString().trim().isLength({ max: 400 }),
        body('receipt_url').optional({ values: 'falsy' }).isString().trim().isLength({ max: 1000 }),
    ],
    validate,
    async (req, res) => {
        const vRes = await pool.query('SELECT id FROM vehicles_3d WHERE id = $1 AND owner_user_id = $2', [req.valid.id, req.user.id]);
        if (!vRes.rows.length) return res.status(404).json({ success: false, error: 'Vehicle not found' });

        const { rows: [log] } = await pool.query(
            `INSERT INTO vehicle_maintenance_logs (vehicle_id, user_id, service_date, mileage_km, category, notes, receipt_url, verified)
             VALUES ($1, $2, $3, $4, $5, $6, $7, false)
             RETURNING *`,
            [
                req.valid.id,
                req.user.id,
                req.valid.service_date.slice(0, 10),
                req.valid.mileage_km ?? null,
                req.valid.category,
                req.valid.notes || null,
                req.valid.receipt_url || null,
            ]
        );
        return res.status(201).json({ success: true, maintenance_log: log });
    }
);

historyAndInspectionRouter.get('/:id/inspection', [param('id').isInt({ min: 1 }).toInt()], validate, async (req, res) => {
    const { rows } = await pool.query(
        'SELECT * FROM inspection_reports WHERE vehicle_id = $1 ORDER BY inspected_at DESC LIMIT 1',
        [req.valid.id]
    );
    return res.json({
        success: true,
        report: rows[0] ? { ...rows[0], overall_score: Number(rows[0].overall_score) } : null,
    });
});

historyAndInspectionRouter.post(
    '/:id/inspection',
    [
        param('id').isInt({ min: 1 }).toInt(),
        body('overall_score').isFloat({ min: 0, max: 10 }).toFloat(),
        body('categories_json').optional().isObject(),
        body('paint_map_json').optional().isObject(),
        body('tire_condition').optional({ values: 'null' }).isIn(['good', 'moderate', 'replace_soon']),
        body('hybrid_soh_pct').optional({ values: 'null' }).isInt({ min: 0, max: 100 }).toInt(),
        body('obd_fault_codes').optional().isArray({ max: 50 }),
        body('summary_notes').optional({ values: 'falsy' }).isString().trim().isLength({ max: 1000 }),
    ],
    validate,
    async (req, res) => {
        const isAdmin = req.user.user_type === 'admin';
        const vRes = await pool.query(
            isAdmin ? 'SELECT id FROM vehicles_3d WHERE id = $1' : 'SELECT id FROM vehicles_3d WHERE id = $1 AND owner_user_id = $2',
            isAdmin ? [req.valid.id] : [req.valid.id, req.user.id]
        );
        if (!vRes.rows.length) return res.status(404).json({ success: false, error: 'Vehicle not found' });

        const { rows: [report] } = await pool.query(
            `INSERT INTO inspection_reports
                (vehicle_id, inspector_user_id, overall_score, categories_json, paint_map_json, tire_condition, hybrid_soh_pct, obd_fault_codes, summary_notes)
             VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6, $7, $8::jsonb, $9)
             RETURNING *`,
            [
                req.valid.id,
                req.user.id,
                req.valid.overall_score,
                JSON.stringify(req.valid.categories_json || {}),
                JSON.stringify(req.valid.paint_map_json || {}),
                req.valid.tire_condition || null,
                req.valid.hybrid_soh_pct ?? null,
                JSON.stringify(req.valid.obd_fault_codes || []),
                req.valid.summary_notes || null,
            ]
        );

        await pool.query(
            `UPDATE vehicles_3d
             SET inspection_score = $1, paint_map_json = $2::jsonb, hybrid_soh_pct = COALESCE($3, hybrid_soh_pct)
             WHERE id = $4`,
            [req.valid.overall_score, JSON.stringify(req.valid.paint_map_json || {}), req.valid.hybrid_soh_pct ?? null, req.valid.id]
        );

        return res.status(201).json({ success: true, report: { ...report, overall_score: Number(report.overall_score) } });
    }
);

// ── 1b. Historical Chassis Photo Archive & Duplicate pHash Guard (FR-DOC-08 / FR-CAP-09) ──
historyAndInspectionRouter.get('/:id/archive', [param('id').isInt({ min: 1 }).toInt()], validate, async (req, res) => {
    const [jdmRes, dupRes] = await Promise.all([
        pool.query('SELECT chassis_hash FROM jdm_auction_checks WHERE vehicle_id = $1 ORDER BY created_at DESC LIMIT 1', [req.valid.id]).catch(() => ({ rows: [] })),
        pool.query(
            `SELECT fp2.vehicle_id AS matched_vehicle_id, fp1.frame_index, fp1.phash_hex
             FROM frame_phashes fp1
             JOIN frame_phashes fp2 ON fp1.phash_hex = fp2.phash_hex AND fp2.vehicle_id <> fp1.vehicle_id
             WHERE fp1.vehicle_id = $1
             LIMIT 10`,
            [req.valid.id]
        ).catch(() => ({ rows: [] })),
    ]);
    const chassisHash = jdmRes.rows[0]?.chassis_hash || null;
    const archiveRes = chassisHash
        ? await pool.query(
              'SELECT id, vehicle_id, snapshot_url, mileage_km, auction_grade, captured_at FROM chassis_photo_archive WHERE chassis_hash = $1 ORDER BY captured_at DESC LIMIT 20',
              [chassisHash]
          ).catch(() => ({ rows: [] }))
        : { rows: [] };

    return res.json({
        success: true,
        chassis_hash: chassisHash,
        historical_snapshots: archiveRes.rows || [],
        duplicate_frame_alerts: dupRes.rows || [],
    });
});

// ── 2. Instant Car Valuation Estimator (/api/valuation/estimate) ─────────────
const valuationRouter = express.Router();

valuationRouter.post(
    '/estimate',
    [
        body('make').isString().trim().isLength({ min: 2, max: 60 }),
        body('model').isString().trim().isLength({ min: 1, max: 80 }),
        body('model_year').isInt({ min: 1990, max: 2027 }).toInt(),
        body('mileage_km').optional({ values: 'null' }).isInt({ min: 0, max: 1_000_000 }).toInt(),
        body('city').optional({ values: 'falsy' }).isString().trim(),
    ],
    validate,
    async (req, res) => {
        const { make, model, model_year, mileage_km } = req.valid;
        const compsRes = await pool.query(
            `SELECT asking_price FROM vehicles_3d
             WHERE LOWER(make) = LOWER($1) AND LOWER(model) = LOWER($2)
               AND model_year BETWEEN $3 - 2 AND $3 + 2
               AND status IN ('published', 'sold', 'reserved')`,
            [make, model, model_year]
        );
        const prices = compsRes.rows.map((r) => Number(r.asking_price)).filter((n) => n > 0).sort((a, b) => a - b);

        if (prices.length >= 2) {
            const avg = Math.round(prices.reduce((s, x) => s + x, 0) / prices.length);
            return res.json({
                success: true,
                valuation: {
                    source: 'verified_autolens_comps',
                    comp_count: prices.length,
                    low_pkr: Math.round(avg * 0.93),
                    mid_pkr: avg,
                    high_pkr: Math.round(avg * 1.07),
                    confidence: prices.length >= 5 ? 'high' : 'moderate',
                },
            });
        }

        // Honest deterministic heuristic stub when fewer than 2 comps exist
        const age = Math.max(0, 2026 - model_year);
        const baseHeuristic = Math.max(1200000, Math.round((6800000 - age * 380000) - ((mileage_km || 50000) * 6)));
        return res.json({
            success: true,
            valuation: {
                source: 'indicative_stub_heuristic',
                comp_count: prices.length,
                low_pkr: Math.round(baseHeuristic * 0.9),
                mid_pkr: baseHeuristic,
                high_pkr: Math.round(baseHeuristic * 1.1),
                confidence: 'low',
                note: 'Fewer than 2 verified AutoLens comparables available yet — indicative market stub only.',
            },
        });
    }
);

// ── 3. Verified Dealer Reviews (/api/dealers/:slug/reviews) ──────────────────
const dealerReviewsRouter = express.Router();
dealerReviewsRouter.use(authMiddleware);

dealerReviewsRouter.get('/:slug/reviews', [param('slug').matches(/^[a-z0-9-]+$/)], validate, async (req, res) => {
    const dRes = await pool.query('SELECT id FROM dealers WHERE slug = $1 AND verification_status = \'verified\'', [req.valid.slug]);
    if (!dRes.rows.length) return res.status(404).json({ success: false, error: 'Dealer not found' });

    const { rows } = await pool.query(
        `SELECT r.id, r.rating, r.review, r.purchase_verified, r.created_at, u.name AS buyer_name
         FROM dealer_reviews r
         JOIN users u ON u.id = r.buyer_id
         WHERE r.dealer_id = $1
         ORDER BY r.created_at DESC`,
        [dRes.rows[0].id]
    );
    const avg = rows.length ? Math.round((rows.reduce((s, r) => s + Number(r.rating), 0) / rows.length) * 10) / 10 : null;
    return res.json({ success: true, avg_rating: avg, count: rows.length, reviews: rows });
});

dealerReviewsRouter.post(
    '/:slug/reviews',
    [
        param('slug').matches(/^[a-z0-9-]+$/),
        body('rating').isInt({ min: 1, max: 5 }).toInt(),
        body('review').optional({ values: 'falsy' }).isString().trim().isLength({ max: 600 }),
    ],
    validate,
    async (req, res) => {
        const dRes = await pool.query('SELECT id FROM dealers WHERE slug = $1 AND verification_status = \'verified\'', [req.valid.slug]);
        if (!dRes.rows.length) return res.status(404).json({ success: false, error: 'Dealer not found' });
        const dealerId = dRes.rows[0].id;

        const interaction = await pool.query(
            `SELECT 1 FROM test_drive_bookings b
             JOIN vehicles_3d v ON v.id = b.vehicle_id
             WHERE v.dealer_id = $1 AND b.buyer_user_id = $2
             UNION ALL
             SELECT 1 FROM vehicle_offers o
             JOIN vehicles_3d v ON v.id = o.vehicle_id
             WHERE v.dealer_id = $1 AND o.buyer_user_id = $2
             LIMIT 1`,
            [dealerId, req.user.id]
        );
        const purchaseVerified = interaction.rows.length > 0;

        const { rows: [review] } = await pool.query(
            `INSERT INTO dealer_reviews (buyer_id, dealer_id, rating, review, purchase_verified)
             VALUES ($1, $2, $3, $4, $5)
             ON CONFLICT (buyer_id, dealer_id) DO UPDATE
               SET rating = EXCLUDED.rating, review = EXCLUDED.review, purchase_verified = EXCLUDED.purchase_verified
             RETURNING *`,
            [req.user.id, dealerId, req.valid.rating, req.valid.review || null, purchaseVerified]
        );
        return res.status(201).json({ success: true, review });
    }
);

// ── 4. Account Security, Device Tokens (React Native) & Deletion (/api/auth) ─
const accountSecurityRouter = express.Router();
accountSecurityRouter.use(authMiddleware);

accountSecurityRouter.post(
    '/device-token',
    [
        body('platform').isIn(['ios', 'android', 'web']),
        body('push_token').isString().trim().isLength({ min: 8, max: 512 }),
        body('device_name').optional({ values: 'falsy' }).isString().trim().isLength({ max: 100 }),
    ],
    validate,
    async (req, res) => {
        const { rows: [token] } = await pool.query(
            `INSERT INTO user_device_tokens (user_id, platform, push_token, device_name, is_active, updated_at)
             VALUES ($1, $2, $3, $4, true, now())
             ON CONFLICT (push_token) DO UPDATE
               SET user_id = EXCLUDED.user_id, is_active = true, updated_at = now()
             RETURNING id, platform, device_name, is_active`,
            [req.user.id, req.valid.platform, req.valid.push_token, req.valid.device_name || null]
        );
        return res.status(201).json({ success: true, device_token: token });
    }
);

accountSecurityRouter.post('/signout-all', async (req, res) => {
    await pool.query('UPDATE users SET token_version = COALESCE(token_version, 0) + 1 WHERE id = $1', [req.user.id]);
    await pool.query('UPDATE user_device_tokens SET is_active = false WHERE user_id = $1', [req.user.id]);
    await audit(req.user.id, 'auth.signout_all', 'user', req.user.id);
    return res.json({ success: true, message: 'All active sessions revoked.' });
});

accountSecurityRouter.get('/export', async (req, res) => {
    const [uRes, vRes, sRes, oRes] = await Promise.all([
        pool.query('SELECT id, name, email, phone, whatsapp_number, user_type, city, created_at FROM users WHERE id = $1', [req.user.id]),
        pool.query('SELECT id, slug, title, status, asking_price, created_at FROM vehicles_3d WHERE owner_user_id = $1', [req.user.id]),
        pool.query('SELECT id, name, filters, frequency, is_active FROM saved_searches WHERE user_id = $1', [req.user.id]),
        pool.query('SELECT id, vehicle_id, offered_price, status, created_at FROM vehicle_offers WHERE buyer_user_id = $1 OR seller_user_id = $1', [req.user.id]),
    ]);
    return res.json({
        success: true,
        exported_at: new Date().toISOString(),
        profile: uRes.rows[0] || null,
        vehicles: vRes.rows,
        saved_searches: sRes.rows,
        offers: oRes.rows,
    });
});

accountSecurityRouter.delete('/account', async (req, res) => {
    if (req.user.user_type === 'admin') {
        return res.status(403).json({ success: false, error: 'Admin accounts cannot self-delete.' });
    }
    await audit(req.user.id, 'auth.account_deleted', 'user', req.user.id);
    await pool.query('DELETE FROM users WHERE id = $1', [req.user.id]);
    return res.json({ success: true, message: 'Account and associated personal data permanently deleted.' });
});

// ── 5. Phase 2 [SCALE] Adapter Stubs (/api/stubs) ────────────────────────────
const scaleStubsRouter = express.Router();
scaleStubsRouter.use(authMiddleware);

scaleStubsRouter.post(
    '/escrow',
    [body('vehicle_id').isInt({ min: 1 }).toInt(), body('amount_pkr').isInt({ min: 50000 }).toInt(), body('has_bank_lien').optional().isBoolean().toBoolean()],
    validate,
    async (req, res) => {
        const vRes = await pool.query('SELECT id, owner_user_id FROM vehicles_3d WHERE id = $1', [req.valid.vehicle_id]);
        if (!vRes.rows.length) return res.status(404).json({ success: false, error: 'Vehicle not found' });
        const { rows: [escrow] } = await pool.query(
            `INSERT INTO escrow_transactions (vehicle_id, buyer_user_id, seller_user_id, amount_pkr, has_bank_lien, status, provider)
             VALUES ($1, $2, $3, $4, $5, 'draft_stub', 'stub_partner_pending')
             RETURNING *`,
            [req.valid.vehicle_id, req.user.id, vRes.rows[0].owner_user_id, req.valid.amount_pkr, Boolean(req.valid.has_bank_lien)]
        );
        return res.status(201).json({
            success: true,
            stub: true,
            note: 'Phase 2 stub recorded. Live escrow partner integration (KeySavvy model) will activate once licensed payment partner is connected.',
            escrow,
        });
    }
);

scaleStubsRouter.post(
    '/sale-agreement',
    [body('vehicle_id').isInt({ min: 1 }).toInt(), body('agreed_price_pkr').isInt({ min: 50000 }).toInt(), body('odometer_km').optional({ values: 'null' }).isInt({ min: 0 }).toInt()],
    validate,
    async (req, res) => {
        const vRes = await pool.query('SELECT id, owner_user_id FROM vehicles_3d WHERE id = $1', [req.valid.vehicle_id]);
        if (!vRes.rows.length) return res.status(404).json({ success: false, error: 'Vehicle not found' });
        const { rows: [agreement] } = await pool.query(
            `INSERT INTO sale_agreements (vehicle_id, buyer_user_id, seller_user_id, agreed_price_pkr, odometer_km, status)
             VALUES ($1, $2, $3, $4, $5, 'draft_stub')
             RETURNING *`,
            [req.valid.vehicle_id, req.user.id, vRes.rows[0].owner_user_id, req.valid.agreed_price_pkr, req.valid.odometer_km ?? null]
        );
        return res.status(201).json({
            success: true,
            stub: true,
            note: 'Phase 2 e-sign stub created.',
            agreement,
        });
    }
);

scaleStubsRouter.get('/wholesale-auctions', async (_req, res) => {
    const { rows } = await pool.query(
        `SELECT a.*, v.slug AS vehicle_slug, v.title AS vehicle_title, v.city, v.auction_grade,
                (SELECT COUNT(*)::int FROM wholesale_bids b WHERE b.auction_id = a.id) AS bid_count
         FROM wholesale_auctions a
         JOIN vehicles_3d v ON v.id = a.vehicle_id
         ORDER BY a.created_at DESC LIMIT 30`
    );
    return res.json({ success: true, stub: true, auctions: rows });
});

scaleStubsRouter.post(
    '/wholesale-auctions',
    [body('vehicle_id').isInt({ min: 1 }).toInt(), body('reserve_price').optional({ values: 'null' }).isInt({ min: 50000 }).toInt()],
    validate,
    async (req, res) => {
        const vRes = await pool.query('SELECT id FROM vehicles_3d WHERE id = $1 AND owner_user_id = $2', [req.valid.vehicle_id, req.user.id]);
        if (!vRes.rows.length) return res.status(404).json({ success: false, error: 'Vehicle not found' });
        const { rows: [auction] } = await pool.query(
            'INSERT INTO wholesale_auctions (vehicle_id, seller_user_id, reserve_price) VALUES ($1, $2, $3) RETURNING *',
            [req.valid.vehicle_id, req.user.id, req.valid.reserve_price ?? null]
        );
        return res.status(201).json({ success: true, stub: true, note: 'C2B Reverse Dealer Auction stub opened for 24h.', auction });
    }
);

scaleStubsRouter.post(
    '/wholesale-auctions/:id/bid',
    authorize('dealer'),
    [param('id').isInt({ min: 1 }).toInt(), body('bid_amount').isInt({ min: 50000 }).toInt(), body('notes').optional({ values: 'falsy' }).isString().trim().isLength({ max: 300 })],
    validate,
    async (req, res) => {
        const dRes = await pool.query('SELECT id FROM dealers WHERE owner_user_id = $1 AND verification_status = \'verified\'', [req.user.id]);
        if (!dRes.rows.length) return res.status(403).json({ success: false, error: 'Verified dealership required to place wholesale bids' });
        const { rows: [bid] } = await pool.query(
            'INSERT INTO wholesale_bids (auction_id, dealer_id, bid_amount, notes) VALUES ($1, $2, $3, $4) RETURNING *',
            [req.valid.id, dRes.rows[0].id, req.valid.bid_amount, req.valid.notes || null]
        );
        return res.status(201).json({ success: true, stub: true, bid });
    }
);

scaleStubsRouter.post(
    '/bank-prequal',
    [
        body('vehicle_id').optional({ values: 'null' }).isInt({ min: 1 }).toInt(),
        body('city').isString().trim().isLength({ min: 2, max: 60 }),
        body('employment_type').isIn(['salaried', 'business', 'self_employed']),
        body('monthly_income').isInt({ min: 10000 }).toInt(),
        body('down_payment').isInt({ min: 0 }).toInt(),
        body('tenure_years').isInt({ min: 1, max: 7 }).toInt(),
    ],
    validate,
    async (req, res) => {
        const { rows: [requestRow] } = await pool.query(
            `INSERT INTO bank_prequal_requests (vehicle_id, user_id, city, employment_type, monthly_income, down_payment, tenure_years, status)
             VALUES ($1, $2, $3, $4, $5, $6, $7, 'stub_queued') RETURNING *`,
            [req.valid.vehicle_id ?? null, req.user.id, req.valid.city, req.valid.employment_type, req.valid.monthly_income, req.valid.down_payment, req.valid.tenure_years]
        );
        return res.status(201).json({
            success: true,
            stub: true,
            note: 'Pre-qualification saved. Live Pakistani bank routing will connect in Phase 2.',
            request: requestRow,
        });
    }
);

scaleStubsRouter.post(
    '/insurance-quote',
    [body('vehicle_id').optional({ values: 'null' }).isInt({ min: 1 }).toInt(), body('vehicle_value').isInt({ min: 100000 }).toInt(), body('coverage_type').optional().isIn(['comprehensive', 'takaful', 'third_party'])],
    validate,
    async (req, res) => {
        const { rows: [quoteReq] } = await pool.query(
            `INSERT INTO insurance_quote_requests (vehicle_id, user_id, vehicle_value, coverage_type, status)
             VALUES ($1, $2, $3, $4, 'stub_queued') RETURNING *`,
            [req.valid.vehicle_id ?? null, req.user.id, req.valid.vehicle_value, req.valid.coverage_type || 'comprehensive']
        );
        const estAnnual = Math.round(req.valid.vehicle_value * (req.valid.coverage_type === 'third_party' ? 0.004 : 0.0175));
        return res.status(201).json({
            success: true,
            stub: true,
            estimated_annual_premium_pkr: estAnnual,
            note: 'Indicative insurance/takaful stub estimate. Partner insurers connect in Phase 2.',
            request: quoteReq,
        });
    }
);

module.exports = {
    historyAndInspectionRouter,
    valuationRouter,
    dealerReviewsRouter,
    accountSecurityRouter,
    scaleStubsRouter,
};
