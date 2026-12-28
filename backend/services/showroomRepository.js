/**
 * SQL data-access layer for AutoLens 3D Vehicle Digital Twins & Showroom Links.
 * All queries are parameterised and enforce public visibility boundaries.
 */
const pool = require('../db');

const toNum = (v) => (v === null || v === undefined ? null : Number(v));

// Shared Showroom Links stay reachable for published, reserved, and sold cars
// (never 404 for Sold/Reserved — FR-3D-06), unless the owning dealership is suspended.
const LINK_VISIBLE_SQL = `
    v.status IN ('published', 'reserved', 'sold')
    AND (d.id IS NULL OR d.verification_status <> 'suspended')`;

// Marketplace feeds show ONLY active published cars with at least one 3D frame.
const MARKETPLACE_LIVE_SQL = `
    v.status = 'published'
    AND v.is_public_marketplace = true
    AND (d.id IS NULL OR d.verification_status = 'verified')
    AND EXISTS (SELECT 1 FROM vehicle_spin_frames f WHERE f.vehicle_id = v.id)`;

const mapVehicleRow = (r) => ({
    ...r,
    asking_price: toNum(r.asking_price),
    mileage_km: toNum(r.mileage_km),
    engine_cc: toNum(r.engine_cc),
    view_count: toNum(r.view_count) || 0,
    whatsapp_click_count: toNum(r.whatsapp_click_count) || 0,
    frame_count: r.frame_count !== undefined ? Number(r.frame_count) : undefined,
    hotspot_count: r.hotspot_count !== undefined ? Number(r.hotspot_count) : undefined,
});

const NEARBY_CITIES = {
    islamabad: ['Islamabad', 'Rawalpindi'],
    rawalpindi: ['Rawalpindi', 'Islamabad'],
    lahore: ['Lahore', 'Gujranwala', 'Sheikhupura'],
    karachi: ['Karachi', 'Hyderabad'],
    peshawar: ['Peshawar', 'Mardan'],
};

async function listPublicShowrooms(filters = {}) {
    const where = [MARKETPLACE_LIVE_SQL];
    const params = [];
    const add = (sql, val) => {
        params.push(val);
        where.push(sql.replace('?', `$${params.length}`));
    };

    if (filters.q) {
        add(`(v.title ILIKE ? OR v.make ILIKE ? OR v.model ILIKE ? OR COALESCE(v.variant_name, '') ILIKE ?)`, `%${filters.q}%`);
        // Replace remaining ? occurrences with the same positional index
        const idx = params.length;
        where[where.length - 1] = `(v.title ILIKE $${idx} OR v.make ILIKE $${idx} OR v.model ILIKE $${idx} OR COALESCE(v.variant_name, '') ILIKE $${idx})`;
    }
    if (filters.city) {
        const radius = Number(filters.city_radius_km || 0);
        const cluster = radius >= 30 ? NEARBY_CITIES[String(filters.city).toLowerCase()] : null;
        if (cluster) add('v.city = ANY(?)', cluster);
        else add('LOWER(v.city) = LOWER(?)', filters.city);
    }
    if (filters.make) add('LOWER(v.make) = LOWER(?)', filters.make);
    if (filters.body_type) add('v.body_type = ?', filters.body_type);
    if (filters.verified_only) where.push(`v.verification_status = 'verified'`);
    if (filters.open_to_exchange) where.push(`v.open_to_exchange = true`);
    if (filters.is_fixed_price) where.push(`v.is_fixed_price = true`);
    if (filters.has_interior) where.push(`EXISTS (SELECT 1 FROM vehicle_interior_panoramas p WHERE p.vehicle_id = v.id)`);
    if (filters.has_3d) where.push(`EXISTS (SELECT 1 FROM vehicle_3d_models m3 WHERE m3.vehicle_id = v.id AND m3.status = 'ready')`);
    if (filters.has_inspection) where.push(`v.inspection_score IS NOT NULL`);
    if (filters.has_warranty) where.push(`v.warranty_badge IS NOT NULL`);
    if (filters.min_price) add('v.asking_price >= ?', Number(filters.min_price));
    if (filters.max_price) add('v.asking_price <= ?', Number(filters.max_price));
    if (filters.min_year) add('v.model_year >= ?', Number(filters.min_year));
    if (filters.max_year) add('v.model_year <= ?', Number(filters.max_year));
    if (filters.max_mileage) add('v.mileage_km <= ?', Number(filters.max_mileage));
    if (filters.transmission) add('v.transmission = ?', filters.transmission);
    if (filters.fuel_type) add('v.fuel_type = ?', filters.fuel_type);
    if (filters.registration_status) add('v.registration_status = ?', filters.registration_status);
    if (filters.max_engine_cc) add('v.engine_cc <= ?', Number(filters.max_engine_cc));
    if (filters.max_owner_count) add('COALESCE(v.owner_count, 1) <= ?', Number(filters.max_owner_count));
    if (filters.max_monthly_installment) {
        // Approximate max price from 30% down, 5yr @ 17.75% Islamic financing factor (~0.0252/mo per financed PKR)
        const estMaxPrice = Math.round((Number(filters.max_monthly_installment) / 0.0252) / 0.7);
        add('v.asking_price <= ?', estMaxPrice);
    }
    if (filters.seller_type === 'dealer') where.push('v.dealer_id IS NOT NULL');
    if (filters.seller_type === 'individual') where.push('v.dealer_id IS NULL');
    if (filters.min_grade) {
        add(`v.auction_grade ~ '^[0-9]+(\\.[0-9]+)?$' AND v.auction_grade::numeric >= ?`, Number(filters.min_grade));
    }

    const sortMap = {
        newest: 'v.created_at DESC, v.id DESC',
        price_asc: 'v.asking_price ASC, v.id DESC',
        price_desc: 'v.asking_price DESC, v.id DESC',
        mileage_asc: 'COALESCE(v.mileage_km, 9999999) ASC, v.id DESC',
        best_deal: 'v.asking_price ASC, v.id DESC',
        biggest_drop: 'COALESCE((SELECT ph.drop_pct FROM vehicle_price_history ph WHERE ph.vehicle_id = v.id ORDER BY ph.changed_at DESC LIMIT 1), 0) DESC, v.id DESC',
        highest_grade: `CASE WHEN v.auction_grade ~ '^[0-9]+(\\.[0-9]+)?$' THEN v.auction_grade::numeric ELSE 0 END DESC, v.id DESC`,
        recently_inspected: 'COALESCE(v.inspection_score, 0) DESC, v.id DESC',
    };
    const orderBy = sortMap[filters.sort] || sortMap.newest;

    const limit = Math.min(48, Math.max(1, Number(filters.limit) || 12));
    const page = Math.max(1, Number(filters.page) || 1);
    const offset = (page - 1) * limit;

    const countRes = await pool.query(
        `SELECT COUNT(*)::int AS total
         FROM vehicles_3d v
         LEFT JOIN dealers d ON d.id = v.dealer_id
         WHERE ${where.join(' AND ')}`,
        params
    );

    const listParams = [...params, limit, offset];
    const { rows } = await pool.query(
        `SELECT v.id, v.slug, v.title, v.make, v.model, v.variant_name, v.model_year,
                v.body_type, v.city, v.asking_price, v.mileage_km, v.transmission, v.fuel_type,
                v.exterior_color, v.engine_cc, v.auction_grade, v.status, v.verification_status,
                v.phone_privacy, v.open_to_exchange, v.is_fixed_price, v.warranty_badge, v.return_window_days,
                v.inspection_score, v.hybrid_soh_pct, v.published_at,
                v.is_demo, v.view_count, v.created_at,
                d.business_name AS dealer_name, d.slug AS dealer_slug,
                d.verification_status AS dealer_verification_status, d.is_demo AS dealer_is_demo,
                u.name AS seller_name,
                (SELECT COALESCE(f.studio_url, f.masked_url, f.preview_url)
                 FROM vehicle_spin_frames f WHERE f.vehicle_id = v.id
                 ORDER BY f.frame_index ASC LIMIT 1) AS hero_image,
                (SELECT COUNT(*)::int FROM vehicle_spin_frames f WHERE f.vehicle_id = v.id) AS frame_count,
                (SELECT COUNT(*)::int FROM vehicle_hotspots h WHERE h.vehicle_id = v.id) AS hotspot_count,
                EXISTS (SELECT 1 FROM vehicle_interior_panoramas p WHERE p.vehicle_id = v.id) AS has_interior,
                EXISTS (SELECT 1 FROM vehicle_3d_models m3 WHERE m3.vehicle_id = v.id AND m3.status = 'ready') AS has_3d,
                (SELECT ph.drop_pct FROM vehicle_price_history ph WHERE ph.vehicle_id = v.id AND ph.drop_pct > 0 ORDER BY ph.changed_at DESC LIMIT 1) AS price_drop_pct
         FROM vehicles_3d v
         JOIN users u ON u.id = v.owner_user_id
         LEFT JOIN dealers d ON d.id = v.dealer_id
         WHERE ${where.join(' AND ')}
         ORDER BY ${orderBy}
         LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        listParams
    );

    const total = countRes.rows[0]?.total || 0;
    const vehicles = rows.map(mapVehicleRow);
    // Attach lightweight fair-price tier across loaded comparables (ignores sponsorships)
    const { computePriceBenchmark } = require('./priceBenchmark');
    const enriched = vehicles.map((v) => {
        const bench = computePriceBenchmark({ subjectVehicle: v, comparableVehicles: vehicles });
        return {
            ...v,
            deal_tier: bench.tier || null,
            deal_label: bench.status === 'benchmarked' ? bench.label : null,
        };
    });
    return {
        total,
        page,
        limit,
        total_pages: Math.max(1, Math.ceil(total / limit)),
        vehicles: enriched,
    };
}

async function getShowroomVehicleBySlug(slug) {
    const { rows } = await pool.query(
        `SELECT v.*,
                u.name AS seller_name, u.phone AS owner_phone, u.whatsapp_number AS owner_whatsapp,
                d.id AS dealer_record_id, d.business_name AS dealer_name, d.slug AS dealer_slug,
                d.city AS dealer_city, d.address AS dealer_address, d.phone AS dealer_phone,
                d.dealership_type, d.verification_status AS dealer_verification_status,
                d.is_demo AS dealer_is_demo
         FROM vehicles_3d v
         JOIN users u ON u.id = v.owner_user_id
         LEFT JOIN dealers d ON d.id = v.dealer_id
         WHERE v.slug = $1 AND ${LINK_VISIBLE_SQL}`,
        [slug]
    );
    return rows[0] ? mapVehicleRow(rows[0]) : null;
}

async function getSpinFrames(vehicleId) {
    const { rows } = await pool.query(
        `SELECT id, frame_index, angle_deg, preview_url, high_res_url, masked_url, studio_url
         FROM vehicle_spin_frames
         WHERE vehicle_id = $1
         ORDER BY frame_index ASC`,
        [vehicleId]
    );
    return rows;
}

async function getInteriorPanorama(vehicleId) {
    const { rows } = await pool.query(
        `SELECT id, panorama_url, preview_url, default_yaw, default_pitch
         FROM vehicle_interior_panoramas
         WHERE vehicle_id = $1`,
        [vehicleId]
    );
    return rows[0] || null;
}

function buildWorldPos(row) {
    if (
        row.world_x === null || row.world_x === undefined ||
        row.world_y === null || row.world_y === undefined ||
        row.world_z === null || row.world_z === undefined
    ) {
        return null;
    }
    const x = Number(row.world_x);
    const y = Number(row.world_y);
    const z = Number(row.world_z);
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return null;
    return { x, y, z };
}

async function getHotspots(vehicleId) {
    const { rows } = await pool.query(
        `SELECT id, hotspot_type, view_mode, title, description, category,
                frame_index, x_pct, y_pct, world_x, world_y, world_z,
                closeup_url, is_editable, sort_order
         FROM vehicle_hotspots
         WHERE vehicle_id = $1
         ORDER BY sort_order ASC, id ASC`,
        [vehicleId]
    );
    return rows.map((h) => ({
        ...h,
        x_pct: Number(h.x_pct),
        y_pct: Number(h.y_pct),
        world_pos: buildWorldPos(h),
    }));
}

async function getVehicleDefects(vehicleId) {
    try {
        const { rows } = await pool.query(
            `SELECT id, panel_zone, defect_type, severity, frame_index, frame_angle,
                    x_pct, y_pct, world_x, world_y, world_z,
                    crop_url, macro_photo_url, confidence,
                    seller_note, seller_note_updated_at, verified_by_cv
             FROM vehicle_defects
             WHERE vehicle_id = $1 AND is_dismissed = false
             ORDER BY id ASC`,
            [vehicleId]
        );
        const { estimateDefectRepairCostPkr } = require('./cvService');
        return (rows || []).map((d) => ({
            ...d,
            x_pct: Number(d.x_pct),
            y_pct: Number(d.y_pct),
            confidence: Number(d.confidence),
            world_pos: buildWorldPos(d),
            repair_cost_estimate: estimateDefectRepairCostPkr(d.defect_type, d.severity),
        }));
    } catch {
        return [];
    }
}

async function getVehicle3DModel(vehicleId) {
    try {
        const { rows } = await pool.query(
            `SELECT engine, status, splat_url, splat_preview_url,
                    point_count, file_size_bytes, preview_size_bytes,
                    quality_psnr, default_camera_json, bounds_json, gpu_seconds, updated_at
             FROM vehicle_3d_models
             WHERE vehicle_id = $1`,
            [vehicleId]
        );
        return rows[0] || null;
    } catch {
        return null;
    }
}

async function getVehicleVoiceovers(vehicleId) {
    try {
        const { rows } = await pool.query(
            `SELECT language, script_text, audio_url, captions_vtt, camera_cues,
                    duration_sec, provider, status
             FROM vehicle_voiceovers
             WHERE vehicle_id = $1 AND status = 'ready'`,
            [vehicleId]
        );
        const map = {};
        for (const r of rows || []) {
            map[r.language] = {
                language: r.language,
                script_text: r.script_text,
                audio_url: r.audio_url || null,
                captions_vtt: r.captions_vtt,
                camera_cues: Array.isArray(r.camera_cues) ? r.camera_cues : [],
                duration_sec: Number(r.duration_sec || 36),
                provider: r.provider,
            };
        }
        return map;
    } catch {
        return {};
    }
}

async function getSimilarVehicles(vehicle, limit = 4) {
    const { rows } = await pool.query(
        `SELECT v.id, v.slug, v.title, v.make, v.model, v.model_year, v.city,
                v.asking_price, v.mileage_km, v.auction_grade, v.verification_status, v.is_demo,
                (SELECT COALESCE(f.studio_url, f.masked_url, f.preview_url)
                 FROM vehicle_spin_frames f WHERE f.vehicle_id = v.id
                 ORDER BY f.frame_index ASC LIMIT 1) AS hero_image
         FROM vehicles_3d v
         LEFT JOIN dealers d ON d.id = v.dealer_id
         WHERE v.id <> $1 AND ${MARKETPLACE_LIVE_SQL}
         ORDER BY (LOWER(v.city) = LOWER($2)) DESC, (v.body_type = $3) DESC, v.created_at DESC
         LIMIT $4`,
        [vehicle.id, vehicle.city, vehicle.body_type, limit]
    );
    return rows.map(mapVehicleRow);
}

async function incrementViewCount(vehicleId) {
    await pool.query('UPDATE vehicles_3d SET view_count = view_count + 1 WHERE id = $1', [vehicleId]);
}

async function recordTelemetryEvent({ vehicleId, sessionHash, source, eventType, hotspotId, durationSec }) {
    await pool.query(
        `INSERT INTO vehicle_telemetry_events
            (vehicle_id, session_hash, source, event_type, hotspot_id, duration_sec)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [vehicleId, sessionHash || null, source, eventType, hotspotId || null, durationSec ?? null]
    );
    if (eventType === 'whatsapp_click') {
        await pool.query(
            'UPDATE vehicles_3d SET whatsapp_click_count = whatsapp_click_count + 1 WHERE id = $1',
            [vehicleId]
        );
    }
}

async function getComparableVehicles(vehicle) {
    try {
        const { rows } = await pool.query(
            `SELECT id, make, model, model_year, asking_price
             FROM vehicles_3d
             WHERE id <> $1
               AND LOWER(make) = LOWER($2)
               AND LOWER(model) = LOWER($3)
               AND model_year BETWEEN $4 - 1 AND $4 + 1
               AND status IN ('published', 'reserved', 'sold')
             LIMIT 30`,
            [vehicle.id, vehicle.make, vehicle.model, Number(vehicle.model_year || 0)]
        );
        return rows.map((r) => ({ ...r, asking_price: Number(r.asking_price) }));
    } catch {
        return [];
    }
}

module.exports = {
    listPublicShowrooms,
    getComparableVehicles,
    getShowroomVehicleBySlug,
    getSpinFrames,
    getInteriorPanorama,
    getHotspots,
    getVehicleDefects,
    getVehicleVoiceovers,
    getVehicle3DModel,
    getSimilarVehicles,
    incrementViewCount,
    recordTelemetryEvent,
};
