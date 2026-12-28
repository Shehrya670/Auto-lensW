/**
 * AutoLens v2.0 Phase 4 Router — Auth OTP/Magic/KYC, Trust Center, Stolen Check,
 * Safe Meeting Spots, Fraud Heuristics, Dealer Agent Assignment, Reply-Time SLA,
 * Bulk CSV Import/Export & 1-Click Social Syndication Export Pack.
 *
 * Clearly marks external-provider stubs (`stub: true`) where SMS/WhatsApp BSP,
 * Google OAuth, NADRA/CPLC, or FFmpeg Reel workers are not yet connected.
 */
const crypto = require('crypto');
const express = require('express');
const jwt = require('jsonwebtoken');
const { body, param, query } = require('express-validator');
const pool = require('../db');
const { authMiddleware, authorize } = require('../middleware/auth');
const { loadDealer, audit } = require('../middleware/dealer');
const { validate } = require('../middleware/validate');
const { redactPii } = require('../services/verificationService');

const hashCode = (val) => crypto.createHash('sha256').update(String(val || '').trim()).digest('hex');
const maskCnic = (raw) => {
    const digits = String(raw || '').replace(/\D/g, '');
    if (digits.length < 7) return '*****';
    return `${digits.slice(0, 5)}-*****-${digits.slice(-1)}`;
};

/** Pure Automated Fraud Heuristics evaluator (FR-TRUST-03). */
function evaluateListingFraudHeuristics({ askingPrice, medianCompPrice = null, duplicateFrameCount = 0, duplicateChassis = false }) {
    const flags = [];
    const price = Number(askingPrice || 0);
    if (medianCompPrice && price > 0 && price < Number(medianCompPrice) * 0.55) {
        flags.push({
            code: 'BAIT_PRICE_ANOMALY',
            severity: 'high',
            message: `Asking price is below 55% of comparable market median (PKR ${Number(medianCompPrice).toLocaleString('en-US')}).`,
        });
    }
    if (duplicateFrameCount > 0) {
        flags.push({
            code: 'DUPLICATE_PHOTOS_DETECTED',
            severity: 'high',
            message: `${duplicateFrameCount} frame(s) match another listing's photo fingerprint.`,
        });
    }
    if (duplicateChassis) {
        flags.push({
            code: 'DUPLICATE_CHASSIS_ACTIVE',
            severity: 'critical',
            message: 'Chassis number already appears on another active listing.',
        });
    }
    return flags;
}

// ── 1. Auth OTP, Magic Login, KYC & Active Devices (/api/auth) ───────────────
const authExtRouter = express.Router();

// Passwordless Magic Code / Google OAuth adapter (FR-AUTH-07)
authExtRouter.post(
    '/magic/request',
    [body('email').isEmail().normalizeEmail()],
    validate,
    async (req, res) => {
        const code = String(crypto.randomInt(100000, 999999));
        const uRes = await pool.query('SELECT id FROM users WHERE email = $1 AND is_active = true', [req.valid.email]);
        if (uRes.rows.length) {
            await pool.query(
                `INSERT INTO auth_otps (user_id, channel, target, code_hash, expires_at)
                 VALUES ($1, 'magic_login', $2, $3, now() + interval '10 minutes')`,
                [uRes.rows[0].id, req.valid.email, hashCode(code)]
            );
        }
        return res.json({
            success: true,
            stub: !process.env.SENDGRID_API_KEY,
            message: 'If that account exists, a 6-digit sign-in code was generated.',
            ...(process.env.NODE_ENV !== 'production' ? { dev_code: code } : {}),
        });
    }
);

authExtRouter.post(
    '/magic/verify',
    [body('email').isEmail().normalizeEmail(), body('code').isString().trim().isLength({ min: 6, max: 6 })],
    validate,
    async (req, res) => {
        const otpRes = await pool.query(
            `SELECT * FROM auth_otps
             WHERE channel = 'magic_login' AND target = $1 AND code_hash = $2
               AND consumed_at IS NULL AND expires_at > now()
             ORDER BY created_at DESC LIMIT 1`,
            [req.valid.email, hashCode(req.valid.code)]
        );
        if (!otpRes.rows.length) return res.status(401).json({ success: false, error: 'Invalid or expired sign-in code.' });

        await pool.query('UPDATE auth_otps SET consumed_at = now() WHERE id = $1', [otpRes.rows[0].id]);
        const uRes = await pool.query(
            'SELECT id, name, email, user_type, city, phone, phone_verified, kyc_status, token_version FROM users WHERE id = $1',
            [otpRes.rows[0].user_id]
        );
        if (!uRes.rows.length) return res.status(404).json({ success: false, error: 'User not found' });
        const user = uRes.rows[0];
        if (user.user_type === 'admin') return res.status(403).json({ success: false, error: 'Admins must use /admin/login.' });
        const token = jwt.sign(
            { user: { id: user.id, name: user.name, email: user.email, user_type: user.user_type, tv: Number(user.token_version ?? 0) } },
            process.env.JWT_SECRET,
            { expiresIn: process.env.JWT_EXPIRE || '7d' }
        );
        return res.json({ success: true, token, user });
    }
);

authExtRouter.get('/google/status', (_req, res) => {
    return res.json({
        success: true,
        configured: Boolean(process.env.GOOGLE_CLIENT_ID),
        stub: !process.env.GOOGLE_CLIENT_ID,
        note: process.env.GOOGLE_CLIENT_ID ? 'Google OAuth ready.' : 'Set GOOGLE_CLIENT_ID & GOOGLE_CLIENT_SECRET to enable live Google Sign-In.',
    });
});

// Phone / WhatsApp OTP verification (FR-AUTH-06)
authExtRouter.post(
    '/otp/request',
    authMiddleware,
    [
        body('phone').isString().trim().isLength({ min: 10, max: 20 }),
        body('channel').optional().isIn(['phone_otp', 'whatsapp_otp']),
    ],
    validate,
    async (req, res) => {
        const code = String(crypto.randomInt(100000, 999999));
        await pool.query(
            `INSERT INTO auth_otps (user_id, channel, target, code_hash, expires_at)
             VALUES ($1, $2, $3, $4, now() + interval '10 minutes')`,
            [req.user.id, req.valid.channel || 'whatsapp_otp', req.valid.phone, hashCode(code)]
        );
        return res.json({
            success: true,
            stub: !process.env.SMS_PROVIDER_KEY,
            message: '6-digit verification OTP created (SMS/WhatsApp BSP stub when SMS_PROVIDER_KEY unset).',
            ...(process.env.NODE_ENV !== 'production' ? { dev_code: code } : {}),
        });
    }
);

authExtRouter.post(
    '/otp/verify',
    authMiddleware,
    [body('phone').isString().trim().isLength({ min: 10, max: 20 }), body('code').isString().trim().isLength({ min: 6, max: 6 })],
    validate,
    async (req, res) => {
        const otpRes = await pool.query(
            `SELECT id FROM auth_otps
             WHERE user_id = $1 AND target = $2 AND code_hash = $3
               AND channel IN ('phone_otp', 'whatsapp_otp') AND consumed_at IS NULL AND expires_at > now()
             ORDER BY created_at DESC LIMIT 1`,
            [req.user.id, req.valid.phone, hashCode(req.valid.code)]
        );
        if (!otpRes.rows.length) return res.status(400).json({ success: false, error: 'Invalid or expired OTP.' });
        await pool.query('UPDATE auth_otps SET consumed_at = now() WHERE id = $1', [otpRes.rows[0].id]);
        await pool.query('UPDATE users SET phone = $1, phone_verified = true WHERE id = $2', [req.valid.phone, req.user.id]);
        return res.json({ success: true, phone_verified: true });
    }
);

// Seller CNIC + Selfie KYC (Private Vault Only — FR-AUTH-08)
authExtRouter.post(
    '/kyc/submit',
    authMiddleware,
    [
        body('cnic').isString().trim().isLength({ min: 13, max: 18 }),
        body('full_name_on_cnic').isString().trim().isLength({ min: 2, max: 120 }),
        body('front_vault_key').optional({ values: 'falsy' }).isString().trim().isLength({ max: 500 }),
        body('selfie_vault_key').optional({ values: 'falsy' }).isString().trim().isLength({ max: 500 }),
    ],
    validate,
    async (req, res) => {
        const cnicHash = hashCode(req.valid.cnic.replace(/\D/g, ''));
        const masked = maskCnic(req.valid.cnic);
        const { rows: [sub] } = await pool.query(
            `INSERT INTO seller_kyc_submissions (user_id, cnic_hash, cnic_masked, full_name_on_cnic, front_vault_key, selfie_vault_key, status)
             VALUES ($1, $2, $3, $4, $5, $6, 'pending')
             RETURNING id, cnic_masked, full_name_on_cnic, status, created_at`,
            [req.user.id, cnicHash, masked, req.valid.full_name_on_cnic, req.valid.front_vault_key || null, req.valid.selfie_vault_key || null]
        );
        await pool.query("UPDATE users SET kyc_status = 'pending' WHERE id = $1", [req.user.id]);
        await audit(req.user.id, 'kyc.submitted', 'user', req.user.id, { kyc_id: sub.id });
        return res.status(201).json({ success: true, submission: redactPii(sub) });
    }
);

// Active device tokens list (FR-AUTH-09)
authExtRouter.get('/devices', authMiddleware, async (req, res) => {
    const { rows } = await pool.query(
        'SELECT id, platform, device_name, is_active, updated_at FROM user_device_tokens WHERE user_id = $1 ORDER BY updated_at DESC LIMIT 20',
        [req.user.id]
    ).catch(() => ({ rows: [] }));
    return res.json({ success: true, devices: rows });
});

// ── 2. Stolen / Snatched Vehicle Check Slot (FR-DOC-09) ──────────────────────
const stolenCheckRouter = express.Router();
stolenCheckRouter.post(
    '/stolen-check',
    [body('chassis_or_reg').isString().trim().isLength({ min: 4, max: 60 }), body('vehicle_id').optional({ values: 'null' }).isInt({ min: 1 }).toInt()],
    validate,
    async (req, res) => {
        const ref = req.valid.chassis_or_reg.toUpperCase().trim();
        const isSimulatedFlag = ref.endsWith('STOLEN');
        const status = isSimulatedFlag ? 'flagged' : 'clear_stub';
        const { rows: [row] } = await pool.query(
            `INSERT INTO stolen_vehicle_checks (vehicle_id, chassis_or_reg, registry_source, status, notes)
             VALUES ($1, $2, 'cplc_safe_cities_stub', $3, $4)
             RETURNING id, chassis_or_reg, registry_source, status, notes, checked_at`,
            [
                req.valid.vehicle_id ?? null,
                ref,
                status,
                isSimulatedFlag ? 'TEST STOLEN MATCH — flagged by stub adapter.' : 'No local match found. Live CPLC / Punjab Safe Cities API connects in Phase 2.',
            ]
        );
        return res.json({ success: true, stub: true, check: row });
    }
);

// ── 3. Safe Meeting Spots Directory (FR-TRUST-05) & Seller Trust Card (FR-TRUST-02) ──
const trustRouter = express.Router();

trustRouter.get('/safe-spots', [query('city').optional({ values: 'falsy' }).isString().trim()], validate, async (req, res) => {
    const params = [];
    const where = req.valid.city ? (params.push(req.valid.city), 'WHERE is_active = true AND LOWER(city) = LOWER($1)') : 'WHERE is_active = true';
    const { rows } = await pool.query(`SELECT id, city, name, address, spot_type, hours FROM safe_meeting_spots ${where} ORDER BY city, name`, params);
    return res.json({ success: true, spots: rows });
});

trustRouter.get('/sellers/:userId/trust', authMiddleware, [param('userId').isInt({ min: 1 }).toInt()], validate, async (req, res) => {
    const [uRes, salesRes, replyRes, revRes] = await Promise.all([
        pool.query('SELECT id, name, user_type, city, email_verified, phone_verified, kyc_status, created_at FROM users WHERE id = $1', [req.valid.userId]),
        pool.query("SELECT COUNT(*)::int AS sold_count FROM vehicles_3d WHERE owner_user_id = $1 AND status = 'sold'", [req.valid.userId]),
        pool.query(
            `SELECT ROUND(AVG(EXTRACT(EPOCH FROM (responded_at - created_at)) / 60))::int AS avg_reply_min
             FROM vehicle_offers WHERE seller_user_id = $1 AND responded_at IS NOT NULL`,
            [req.valid.userId]
        ).catch(() => ({ rows: [{ avg_reply_min: null }] })),
        pool.query(
            `SELECT ROUND(AVG(r.rating), 1) AS avg_rating, COUNT(*)::int AS review_count
             FROM dealer_reviews r JOIN dealers d ON d.id = r.dealer_id WHERE d.owner_user_id = $1`,
            [req.valid.userId]
        ).catch(() => ({ rows: [{ avg_rating: null, review_count: 0 }] })),
    ]);
    if (!uRes.rows.length) return res.status(404).json({ success: false, error: 'Seller not found' });
    const u = uRes.rows[0];
    const badges = [];
    if (u.email_verified) badges.push('Email Verified');
    if (u.phone_verified) badges.push('Phone Verified');
    if (u.kyc_status === 'verified') badges.push('ID-Verified Seller');
    if (u.user_type === 'dealer') badges.push('Dealership Account');
    const avgMin = replyRes.rows[0]?.avg_reply_min ?? null;
    return res.json({
        success: true,
        trust: {
            user_id: u.id,
            name: u.name,
            city: u.city,
            member_since: u.created_at,
            badges,
            sold_3d_count: salesRes.rows[0]?.sold_count || 0,
            avg_reply_minutes: avgMin,
            reply_sla_label: avgMin !== null ? (avgMin <= 15 ? 'Typically replies in < 15 min' : avgMin <= 60 ? 'Typically replies within 1 hr' : `Typically replies in ~${Math.round(avgMin / 60)} hr`) : null,
            avg_rating: revRes.rows[0]?.avg_rating ? Number(revRes.rows[0].avg_rating) : null,
            review_count: revRes.rows[0]?.review_count || 0,
        },
    });
});

// ── 4. Dealer Agent Assignment, Reply SLA & Bulk CSV Import/Export (FR-B2B-02/07/08) ──
const dealerToolsRouter = express.Router();
dealerToolsRouter.use(authMiddleware, authorize('dealer'), loadDealer);

dealerToolsRouter.put(
    '/vehicles/:id/assign',
    [param('id').isInt({ min: 1 }).toInt(), body('member_id').optional({ values: 'null' }).isInt({ min: 1 }).toInt()],
    validate,
    async (req, res) => {
        const { rows } = await pool.query(
            `UPDATE vehicles_3d SET assigned_member_id = $1 WHERE id = $2 AND dealer_id = $3 RETURNING id, assigned_member_id`,
            [req.valid.member_id ?? null, req.valid.id, req.dealer.id]
        );
        if (!rows.length) return res.status(404).json({ success: false, error: 'Vehicle not found in your dealership' });
        return res.json({ success: true, vehicle: rows[0] });
    }
);

dealerToolsRouter.get('/inventory/export.csv', async (req, res) => {
    const { rows } = await pool.query(
        `SELECT id, slug, title, make, model, variant_name, model_year, city, asking_price, mileage_km, status, verification_status, auction_grade
         FROM vehicles_3d WHERE dealer_id = $1 ORDER BY created_at DESC`,
        [req.dealer.id]
    );
    const cols = ['id', 'slug', 'title', 'make', 'model', 'variant_name', 'model_year', 'city', 'asking_price', 'mileage_km', 'status', 'verification_status', 'auction_grade'];
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csv = [cols.join(','), ...rows.map((r) => cols.map((c) => esc(r[c])).join(','))].join('\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="autolens-inventory-${req.dealer.slug}.csv"`);
    return res.send(csv);
});

dealerToolsRouter.post('/inventory/import-csv', [body('rows').isArray({ min: 1, max: 100 })], validate, async (req, res) => {
    let imported = 0;
    for (const r of req.valid.rows) {
        if (!r.make || !r.model || !r.asking_price || !r.model_year) continue;
        const slug = `${r.make}-${r.model}-${r.model_year}-${crypto.randomBytes(3).toString('hex')}`
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-');
        await pool.query(
            `INSERT INTO vehicles_3d (slug, owner_user_id, dealer_id, title, make, model, variant_name, model_year, city, asking_price, mileage_km, status)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'draft')`,
            [
                slug,
                req.user.id,
                req.dealer.id,
                r.title || `${r.model_year} ${r.make} ${r.model}`,
                String(r.make).slice(0, 60),
                String(r.model).slice(0, 80),
                r.variant_name || null,
                Number(r.model_year),
                r.city || req.dealer.city || 'Islamabad',
                Math.max(1, Number(r.asking_price)),
                r.mileage_km != null ? Number(r.mileage_km) : null,
            ]
        );
        imported += 1;
    }
    return res.status(201).json({ success: true, imported });
});

// ── 5. 1-Click Social Syndication Export Pack (FR-3D-10) ────────────────────
const syndicationRouter = express.Router();
syndicationRouter.use(authMiddleware);

syndicationRouter.get('/:id/syndication-pack', [param('id').isInt({ min: 1 }).toInt()], validate, async (req, res) => {
    const vRes = await pool.query(
        `SELECT v.id, v.slug, v.title, v.make, v.model, v.model_year, v.city, v.asking_price, v.mileage_km, v.auction_grade, v.verification_status,
                (SELECT array_agg(COALESCE(f.studio_url, f.masked_url, f.preview_url) ORDER BY f.frame_index) FROM vehicle_spin_frames f WHERE f.vehicle_id = v.id) AS frame_urls
         FROM vehicles_3d v WHERE v.id = $1 AND v.owner_user_id = $2`,
        [req.valid.id, req.user.id]
    );
    if (!vRes.rows.length) return res.status(404).json({ success: false, error: 'Vehicle not found' });
    const v = vRes.rows[0];
    const pack = {
        caption_en: `${v.title} — PKR ${Number(v.asking_price).toLocaleString('en-US')} in ${v.city}. Inspect in 360° on AutoLens: https://autolens.pk/car/${v.slug}`,
        caption_ur: `${v.title} (${v.city}) — قیمت PKR ${Number(v.asking_price).toLocaleString('en-US')}۔ 360° معائنہ کریں: https://autolens.pk/car/${v.slug}`,
        olx_pakwheels_summary: `${v.title} | ${v.city} | ${v.mileage_km ?? 'N/A'} km${v.auction_grade ? ` | Grade ${v.auction_grade}` : ''} | Verified 3D: https://autolens.pk/car/${v.slug}`,
        frame_urls: v.frame_urls || [],
        reel_job: {
            status: 'stub_pending_ffmpeg_worker',
            format: '9:16 vertical 15s MP4 (spin + price + bilingual voiceover)',
        },
    };
    await pool.query(
        `INSERT INTO syndication_exports (vehicle_id, user_id, format, status, payload) VALUES ($1, $2, 'pack_json', 'ready_stub', $3::jsonb)`,
        [v.id, req.user.id, JSON.stringify(pack)]
    ).catch(() => {});
    return res.json({ success: true, stub: true, pack });
});

module.exports = {
    evaluateListingFraudHeuristics,
    authExtRouter,
    stolenCheckRouter,
    trustRouter,
    dealerToolsRouter,
    syndicationRouter,
};
