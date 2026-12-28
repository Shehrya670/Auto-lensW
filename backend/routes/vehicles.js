/**
 * Authenticated Seller & Dealer 3D Vehicle Digital Twin CRUD — /api/vehicles
 *
 *   GET    /api/vehicles/mine                caller's own 3D vehicles
 *   POST   /api/vehicles                     create a new 3D vehicle draft
 *   PUT    /api/vehicles/:id                 update own vehicle metadata
 *   POST   /api/vehicles/:id/status          lifecycle transitions (draft/published/paused/reserved/sold/archived)
 *   POST   /api/vehicles/:id/hotspots        add an editable feature hotspot
 *   PUT    /api/vehicles/:id/hotspots/:hid   edit an editable feature hotspot (blocks tamper-evident proof shots)
 *   DELETE /api/vehicles/:id/hotspots/:hid   delete an editable feature hotspot (blocks proof shots)
 *   DELETE /api/vehicles/:id                 delete a draft vehicle
 */
const express = require('express');
const { body, param } = require('express-validator');
const pool = require('../db');
const { authMiddleware } = require('../middleware/auth');
const { audit } = require('../middleware/dealer');
const { validate } = require('../middleware/validate');

const router = express.Router();
router.use(authMiddleware);

const BODY_TYPES = ['sedan', 'hatchback', 'suv', 'crossover', 'pickup', 'van', 'kei'];
const TRANSMISSIONS = ['manual', 'automatic', 'cvt', 'dct'];
const FUELS = ['petrol', 'diesel', 'hybrid', 'phev', 'electric'];
const REG_STATUSES = ['registered', 'unregistered'];
const TARGET_STATUSES = ['draft', 'ready', 'published', 'paused', 'reserved', 'sold', 'archived'];

const slugify = (s) =>
    String(s || '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 140) || 'vehicle';

async function loadOwnedVehicle(req, res, vehicleId) {
    const { rows } = await pool.query(
        `SELECT v.*, d.verification_status AS dealer_verification_status
         FROM vehicles_3d v
         LEFT JOIN dealers d ON d.id = v.dealer_id
         WHERE v.id = $1 AND v.owner_user_id = $2`,
        [vehicleId, req.user.id]
    );
    if (!rows.length) {
        res.status(404).json({ success: false, error: 'Vehicle not found' });
        return null;
    }
    if (rows[0].dealer_verification_status === 'suspended') {
        res.status(403).json({
            success: false,
            code: 'DEALER_SUSPENDED',
            error: 'Your dealership is suspended. Contact AutoLens support.',
        });
        return null;
    }
    return rows[0];
}

const vehicleRules = (optional) => {
    const f = (name) => (optional ? body(name).optional() : body(name));
    return [
        f('title').isString().trim().isLength({ min: 3, max: 180 }).withMessage('Title must be 3–180 characters'),
        f('make').isString().trim().isLength({ min: 2, max: 60 }).withMessage('Make is required'),
        f('model').isString().trim().isLength({ min: 1, max: 80 }).withMessage('Model is required'),
        body('variant_name').optional({ values: 'falsy' }).isString().trim().isLength({ max: 120 }),
        f('model_year').isInt({ min: 1980, max: 2100 }).withMessage('Enter a valid model year').toInt(),
        body('body_type').optional({ values: 'falsy' }).isIn(BODY_TYPES).withMessage('Unknown body_type'),
        f('city').isString().trim().isLength({ min: 2, max: 60 }).withMessage('City is required'),
        body('registration_city').optional({ values: 'falsy' }).isString().trim().isLength({ max: 60 }),
        body('registration_status').optional({ values: 'falsy' }).isIn(REG_STATUSES),
        f('asking_price').isInt({ min: 1, max: 1e11 }).withMessage('Asking price must be a positive whole number').toInt(),
        body('mileage_km').optional({ values: 'null' }).isInt({ min: 0, max: 2_000_000 }).toInt(),
        body('transmission').optional({ values: 'falsy' }).isIn(TRANSMISSIONS),
        body('fuel_type').optional({ values: 'falsy' }).isIn(FUELS),
        body('exterior_color').optional({ values: 'falsy' }).isString().trim().isLength({ max: 40 }),
        body('engine_cc').optional({ values: 'null' }).isInt({ min: 100, max: 12000 }).toInt(),
        body('description').optional({ values: 'falsy' }).isString().trim().isLength({ max: 2000 }),
        body('whatsapp_number').optional({ values: 'falsy' }).isString().trim().isLength({ max: 20 }),
        body('contact_phone').optional({ values: 'falsy' }).isString().trim().isLength({ max: 20 }),
        body('is_public_marketplace').optional().isBoolean().toBoolean(),
        body('phone_privacy').optional().isBoolean().toBoolean(),
        body('open_to_exchange').optional().isBoolean().toBoolean(),
        body('is_fixed_price').optional().isBoolean().toBoolean(),
        body('warranty_badge').optional({ values: 'falsy' }).isString().trim().isLength({ max: 60 }),
        body('return_window_days').optional({ values: 'null' }).isInt({ min: 0, max: 90 }).toInt(),
        body('usage_declaration').optional({ values: 'falsy' }).isIn(['personal_family', 'corporate_leased', 'ride_hailing', 'showroom_import']),
        body('owner_count').optional({ values: 'null' }).isInt({ min: 1, max: 20 }).toInt(),
        body('engine_audio_url').optional({ values: 'falsy' }).isString().trim().isLength({ max: 1000 }),
    ];
};

router.get('/mine', async (req, res) => {
    const { rows } = await pool.query(
        `SELECT v.id, v.slug, v.title, v.make, v.model, v.variant_name, v.model_year,
                v.city, v.asking_price, v.mileage_km, v.status, v.verification_status,
                v.is_public_marketplace, v.view_count, v.whatsapp_click_count, v.created_at, v.updated_at,
                (SELECT COUNT(*)::int FROM vehicle_spin_frames f WHERE f.vehicle_id = v.id) AS frame_count,
                (SELECT COALESCE(f.studio_url, f.masked_url, f.preview_url)
                 FROM vehicle_spin_frames f WHERE f.vehicle_id = v.id ORDER BY f.frame_index ASC LIMIT 1) AS hero_image
         FROM vehicles_3d v
         WHERE v.owner_user_id = $1
         ORDER BY v.updated_at DESC`,
        [req.user.id]
    );
    return res.json({
        success: true,
        vehicles: rows.map((r) => ({ ...r, asking_price: Number(r.asking_price) })),
    });
});

router.post('/', vehicleRules(false), validate, async (req, res) => {
    const v = req.valid;
    let dealerId = null;
    if (req.user.user_type === 'dealer') {
        const dRes = await pool.query('SELECT id, verification_status FROM dealers WHERE owner_user_id = $1', [req.user.id]);
        if (dRes.rows[0]) {
            if (dRes.rows[0].verification_status === 'suspended') {
                return res.status(403).json({
                    success: false,
                    code: 'DEALER_SUSPENDED',
                    error: 'Your dealership is suspended. Contact AutoLens support.',
                });
            }
            dealerId = dRes.rows[0].id;
        }
    }

    const baseSlug = slugify(`${v.make}-${v.model}-${v.variant_name || ''}-${v.model_year}`);
    const existing = await pool.query('SELECT slug FROM vehicles_3d WHERE slug = $1 OR slug LIKE $2', [baseSlug, `${baseSlug}-%`]);
    const taken = new Set(existing.rows.map((r) => r.slug));
    let slug = baseSlug;
    for (let n = 2; taken.has(slug); n += 1) slug = `${baseSlug}-${n}`;

    const { rows: [created] } = await pool.query(
        `INSERT INTO vehicles_3d
            (slug, owner_user_id, dealer_id, title, make, model, variant_name, model_year,
             body_type, city, registration_city, registration_status, asking_price, mileage_km,
             transmission, fuel_type, exterior_color, engine_cc, description, whatsapp_number,
             contact_phone, is_public_marketplace, phone_privacy, open_to_exchange, is_fixed_price,
             warranty_badge, return_window_days, usage_declaration, owner_count, engine_audio_url, status)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,'draft')
         RETURNING *`,
        [
            slug,
            req.user.id,
            dealerId,
            v.title,
            v.make,
            v.model,
            v.variant_name || null,
            v.model_year,
            v.body_type || 'sedan',
            v.city,
            v.registration_city || null,
            v.registration_status || 'registered',
            v.asking_price,
            v.mileage_km ?? null,
            v.transmission || 'automatic',
            v.fuel_type || 'petrol',
            v.exterior_color || null,
            v.engine_cc ?? null,
            v.description || null,
            v.whatsapp_number || null,
            v.contact_phone || null,
            v.is_public_marketplace !== undefined ? v.is_public_marketplace : true,
            Boolean(v.phone_privacy),
            Boolean(v.open_to_exchange),
            Boolean(v.is_fixed_price),
            v.warranty_badge || null,
            v.return_window_days ?? null,
            v.usage_declaration || 'personal_family',
            v.owner_count ?? 1,
            v.engine_audio_url || null,
        ]
    );

    await audit(req.user.id, 'vehicle3d.created', 'vehicle_3d', created.id, { slug });
    return res.status(201).json({
        success: true,
        vehicle: { ...created, asking_price: Number(created.asking_price) },
    });
});

router.put(
    '/:id',
    [param('id').isInt({ min: 1 }).toInt(), ...vehicleRules(true)],
    validate,
    async (req, res) => {
        const vehicle = await loadOwnedVehicle(req, res, req.valid.id);
        if (!vehicle) return undefined;

        const updatable = [
            'title', 'make', 'model', 'variant_name', 'model_year', 'body_type', 'city',
            'registration_city', 'registration_status', 'asking_price', 'mileage_km',
            'transmission', 'fuel_type', 'exterior_color', 'engine_cc', 'description',
            'whatsapp_number', 'contact_phone', 'is_public_marketplace',
            'phone_privacy', 'open_to_exchange', 'is_fixed_price', 'warranty_badge',
            'return_window_days', 'usage_declaration', 'owner_count', 'engine_audio_url',
        ];
        const sets = [];
        const values = [];
        for (const key of updatable) {
            if (req.body[key] === undefined) continue;
            values.push(req.valid[key] === '' ? null : req.valid[key] ?? null);
            sets.push(`${key} = $${values.length}`);
        }
        if (!sets.length) {
            return res.status(400).json({ success: false, error: 'Nothing to update' });
        }

        values.push(vehicle.id);
        const { rows: [updated] } = await pool.query(
            `UPDATE vehicles_3d SET ${sets.join(', ')} WHERE id = $${values.length} RETURNING *`,
            values
        );

        // Immutable post-publish edit audit trail (FR-TRUST-04) + price history tracking
        if (['published', 'reserved'].includes(vehicle.status)) {
            const watched = ['asking_price', 'mileage_km', 'auction_grade'];
            for (const f of watched) {
                if (req.body[f] === undefined) continue;
                const oldVal = vehicle[f] !== null && vehicle[f] !== undefined ? String(vehicle[f]) : null;
                const newVal = updated[f] !== null && updated[f] !== undefined ? String(updated[f]) : null;
                if (oldVal !== newVal) {
                    const mileageDrop = f === 'mileage_km' && Number(newVal) < Number(oldVal);
                    await pool.query(
                        `INSERT INTO listing_audit_events (vehicle_id, actor_user_id, field_name, old_value, new_value, flagged)
                         VALUES ($1, $2, $3, $4, $5, $6)`,
                        [vehicle.id, req.user.id, f, oldVal, newVal, mileageDrop]
                    ).catch(() => {});
                    if (f === 'asking_price' && Number(oldVal) > 0) {
                        const dropPct = Number((((Number(oldVal) - Number(newVal)) / Number(oldVal)) * 100).toFixed(2));
                        await pool.query(
                            `INSERT INTO vehicle_price_history (vehicle_id, old_price, new_price, drop_pct)
                             VALUES ($1, $2, $3, $4)`,
                            [vehicle.id, Number(oldVal), Number(newVal), dropPct]
                        ).catch(() => {});
                    }
                }
            }
        }
        await audit(req.user.id, 'vehicle3d.updated', 'vehicle_3d', vehicle.id);
        return res.json({
            success: true,
            vehicle: { ...updated, asking_price: Number(updated.asking_price) },
        });
    }
);

router.post(
    '/:id/status',
    [
        param('id').isInt({ min: 1 }).toInt(),
        body('status').isIn(TARGET_STATUSES).withMessage('Invalid target status'),
    ],
    validate,
    async (req, res) => {
        const vehicle = await loadOwnedVehicle(req, res, req.valid.id);
        if (!vehicle) return undefined;

        const nextStatus = req.valid.status;
        if (nextStatus === 'published') {
            if (vehicle.dealer_id && vehicle.dealer_verification_status !== 'verified') {
                return res.status(403).json({
                    success: false,
                    error: 'Dealership is awaiting verification before publishing vehicles publicly.',
                });
            }
            const frameRes = await pool.query(
                'SELECT COUNT(*)::int AS n FROM vehicle_spin_frames WHERE vehicle_id = $1',
                [vehicle.id]
            );
            if (!frameRes.rows[0]?.n) {
                return res.status(409).json({
                    success: false,
                    error: 'At least one 360° exterior frame is required before publishing.',
                });
            }
        }

        const { rows: [updated] } = await pool.query(
            `UPDATE vehicles_3d
             SET status = $1,
                 published_at = CASE WHEN $1 = 'published' THEN COALESCE(published_at, now()) ELSE published_at END
             WHERE id = $2
             RETURNING id, slug, status, published_at, updated_at`,
            [nextStatus, vehicle.id]
        );
        await audit(req.user.id, `vehicle3d.status_${nextStatus}`, 'vehicle_3d', vehicle.id, {
            from: vehicle.status,
            to: nextStatus,
        });
        return res.json({ success: true, vehicle: updated });
    }
);

router.post(
    '/:id/hotspots',
    [
        param('id').isInt({ min: 1 }).toInt(),
        body('title').isString().trim().isLength({ min: 2, max: 80 }).withMessage('Hotspot title must be 2–80 characters'),
        body('description').optional({ values: 'falsy' }).isString().trim().isLength({ max: 500 }),
        body('category').optional({ values: 'falsy' }).isString().trim().isLength({ max: 40 }),
        body('view_mode').optional({ values: 'falsy' }).isIn(['exterior', 'interior']),
        body('frame_index').optional().isInt({ min: 0, max: 359 }).toInt(),
        body('x_pct').isFloat({ min: 0, max: 100 }).toFloat(),
        body('y_pct').isFloat({ min: 0, max: 100 }).toFloat(),
        body('closeup_url').optional({ values: 'falsy' }).isString().trim().isLength({ max: 500 }),
    ],
    validate,
    async (req, res) => {
        const vehicle = await loadOwnedVehicle(req, res, req.valid.id);
        if (!vehicle) return undefined;

        const v = req.valid;
        const { rows: [hotspot] } = await pool.query(
            `INSERT INTO vehicle_hotspots
                (vehicle_id, hotspot_type, view_mode, title, description, category, frame_index, x_pct, y_pct, closeup_url, is_editable)
             VALUES ($1, 'feature', $2, $3, $4, $5, $6, $7, $8, $9, true)
             RETURNING *`,
            [
                vehicle.id,
                v.view_mode || 'exterior',
                v.title,
                v.description || null,
                v.category || 'feature',
                v.frame_index ?? 0,
                v.x_pct,
                v.y_pct,
                v.closeup_url || null,
            ]
        );
        return res.status(201).json({
            success: true,
            hotspot: { ...hotspot, x_pct: Number(hotspot.x_pct), y_pct: Number(hotspot.y_pct) },
        });
    }
);

router.put(
    '/:id/hotspots/:hotspotId',
    [
        param('id').isInt({ min: 1 }).toInt(),
        param('hotspotId').isInt({ min: 1 }).toInt(),
        body('title').optional().isString().trim().isLength({ min: 2, max: 80 }),
        body('description').optional({ values: 'falsy' }).isString().trim().isLength({ max: 500 }),
    ],
    validate,
    async (req, res) => {
        const vehicle = await loadOwnedVehicle(req, res, req.valid.id);
        if (!vehicle) return undefined;

        const existing = await pool.query(
            'SELECT id, hotspot_type, is_editable FROM vehicle_hotspots WHERE id = $1 AND vehicle_id = $2',
            [req.valid.hotspotId, vehicle.id]
        );
        if (!existing.rows.length) {
            return res.status(404).json({ success: false, error: 'Hotspot not found' });
        }
        if (!existing.rows[0].is_editable || existing.rows[0].hotspot_type === 'proof_shot') {
            return res.status(403).json({
                success: false,
                error: 'Tamper-evident proof shot hotspots cannot be modified.',
            });
        }

        const { rows: [updated] } = await pool.query(
            `UPDATE vehicle_hotspots
             SET title = COALESCE($1, title), description = COALESCE($2, description)
             WHERE id = $3 AND vehicle_id = $4
             RETURNING *`,
            [req.valid.title || null, req.valid.description ?? null, req.valid.hotspotId, vehicle.id]
        );
        return res.json({
            success: true,
            hotspot: { ...updated, x_pct: Number(updated.x_pct), y_pct: Number(updated.y_pct) },
        });
    }
);

router.delete(
    '/:id/hotspots/:hotspotId',
    [param('id').isInt({ min: 1 }).toInt(), param('hotspotId').isInt({ min: 1 }).toInt()],
    validate,
    async (req, res) => {
        const vehicle = await loadOwnedVehicle(req, res, req.valid.id);
        if (!vehicle) return undefined;

        const existing = await pool.query(
            'SELECT id, hotspot_type, is_editable FROM vehicle_hotspots WHERE id = $1 AND vehicle_id = $2',
            [req.valid.hotspotId, vehicle.id]
        );
        if (!existing.rows.length) {
            return res.status(404).json({ success: false, error: 'Hotspot not found' });
        }
        if (!existing.rows[0].is_editable || existing.rows[0].hotspot_type === 'proof_shot') {
            return res.status(403).json({
                success: false,
                error: 'Tamper-evident proof shot hotspots cannot be deleted.',
            });
        }

        await pool.query('DELETE FROM vehicle_hotspots WHERE id = $1 AND vehicle_id = $2', [req.valid.hotspotId, vehicle.id]);
        return res.json({ success: true });
    }
);

// Digital Reservation / 48h Token-Hold Timer (Non-Payment Record — FR-DEAL-04)
router.post(
    '/:id/reserve',
    [
        param('id').isInt({ min: 1 }).toInt(),
        body('hold_hours').optional().isInt({ min: 1, max: 168 }).toInt(),
        body('buyer_user_id').optional({ values: 'null' }).isInt({ min: 1 }).toInt(),
    ],
    validate,
    async (req, res) => {
        const vehicle = await loadOwnedVehicle(req, res, req.valid.id);
        if (!vehicle) return undefined;
        const holdHours = req.valid.hold_hours || 48;
        const { rows: [updated] } = await pool.query(
            `UPDATE vehicles_3d
             SET status = 'reserved',
                 reserved_for_user_id = $1,
                 reserved_until = now() + make_interval(hours => $2)
             WHERE id = $3
             RETURNING id, slug, status, reserved_for_user_id, reserved_until`,
            [req.valid.buyer_user_id ?? null, holdHours, vehicle.id]
        );
        await audit(req.user.id, 'vehicle3d.reserved_hold', 'vehicle_3d', vehicle.id, { hold_hours: holdHours });
        return res.json({ success: true, vehicle: updated });
    }
);

router.delete('/:id', [param('id').isInt({ min: 1 }).toInt()], validate, async (req, res) => {
    const vehicle = await loadOwnedVehicle(req, res, req.valid.id);
    if (!vehicle) return undefined;
    if (vehicle.status !== 'draft') {
        return res.status(409).json({
            success: false,
            error: 'Only draft vehicles can be deleted. Archive or mark sold instead.',
        });
    }
    await pool.query('DELETE FROM vehicles_3d WHERE id = $1 AND owner_user_id = $2', [vehicle.id, req.user.id]);
    await audit(req.user.id, 'vehicle3d.deleted', 'vehicle_3d', vehicle.id);
    return res.json({ success: true });
});

module.exports = router;
