/**
 * Catalogue & offer queries. SQL only — no business rules beyond "what is a
 * live, public offer". All values are parameterised.
 */
const pool = require('../db');
const { DEFAULT_WEIGHTS } = require('./dealScore');

const LAUNCH_CITIES = ['Islamabad', 'Rawalpindi'];

// An offer is public only if it is published, unexpired, not flagged, and the
// dealer is verified. Demo offers are included but carry is_demo for labelling.
const LIVE_OFFER_SQL = `
    o.status = 'published'
    AND o.offer_expiry > now()
    AND o.verification_status <> 'flagged'
    AND d.verification_status = 'verified'`;

const toNum = (v) => (v === null || v === undefined ? null : Number(v));

async function listBrands() {
    const { rows } = await pool.query(`
        SELECT b.id, b.name, b.slug, b.logo_url,
               COUNT(DISTINCT m.id)::int AS model_count,
               COUNT(v.id)::int          AS variant_count
        FROM car_brands b
        LEFT JOIN car_models m   ON m.brand_id = b.id
        LEFT JOIN car_variants v ON v.model_id = m.id AND v.is_active
        GROUP BY b.id
        ORDER BY b.name`);
    return rows;
}

async function listModels(brandSlug) {
    const params = [];
    let where = '';
    if (brandSlug) { params.push(brandSlug); where = 'WHERE b.slug = $1'; }
    const { rows } = await pool.query(`
        SELECT m.id, m.name, m.slug, m.body_type, m.launch_year,
               b.name AS brand_name, b.slug AS brand_slug,
               COUNT(v.id)::int AS variant_count
        FROM car_models m
        JOIN car_brands b ON b.id = m.brand_id
        LEFT JOIN car_variants v ON v.model_id = m.id AND v.is_active
        ${where}
        GROUP BY m.id, b.id
        ORDER BY b.name, m.name`, params);
    return rows;
}

async function listVariantsForModel(modelSlug) {
    const { rows } = await pool.query(`
        SELECT v.id, v.variant_name, v.slug, v.model_year, v.transmission, v.fuel_type,
               v.ex_factory_price
        FROM car_variants v
        JOIN car_models m ON m.id = v.model_id
        WHERE m.slug = $1 AND v.is_active
        ORDER BY v.ex_factory_price NULLS LAST, v.variant_name`, [modelSlug]);
    return rows.map((r) => ({ ...r, ex_factory_price: toNum(r.ex_factory_price) }));
}

async function listCities() {
    const { rows } = await pool.query(`
        SELECT o.city, COUNT(*)::int AS offer_count
        FROM dealer_offers o JOIN dealers d ON d.id = o.dealer_id
        WHERE ${LIVE_OFFER_SQL}
        GROUP BY o.city`);
    const byCity = new Map(rows.map((r) => [r.city, r.offer_count]));
    for (const c of LAUNCH_CITIES) if (!byCity.has(c)) byCity.set(c, 0);
    return [...byCity.entries()]
        .map(([city, offer_count]) => ({ city, offer_count }))
        .sort((a, b) => b.offer_count - a.offer_count || a.city.localeCompare(b.city));
}

async function getStats() {
    const { rows: [r] } = await pool.query(`
        SELECT
          (SELECT COUNT(*)::int FROM car_brands)                                      AS brands,
          (SELECT COUNT(*)::int FROM car_variants WHERE is_active)                    AS variants,
          (SELECT COUNT(*)::int FROM dealers WHERE verification_status = 'verified')  AS verified_dealers,
          (SELECT COUNT(*)::int FROM dealers WHERE verification_status = 'verified' AND is_demo) AS demo_dealers,
          (SELECT COUNT(*)::int FROM dealer_offers o JOIN dealers d ON d.id = o.dealer_id
             WHERE ${LIVE_OFFER_SQL})                                                 AS live_offers,
          (SELECT COUNT(DISTINCT o.city)::int FROM dealer_offers o JOIN dealers d ON d.id = o.dealer_id
             WHERE ${LIVE_OFFER_SQL})                                                 AS cities`);
    return r;
}

const VARIANT_COLUMNS = `
    v.id, v.slug, v.variant_name, v.model_year, v.engine, v.engine_cc, v.transmission,
    v.fuel_type, v.seating_capacity, v.ex_factory_price, v.price_effective_date,
    v.price_source, v.price_is_demo, v.image_url, v.model_id,
    m.name AS model_name, m.slug AS model_slug, m.body_type, m.image_url AS model_image_url,
    b.name AS brand_name, b.slug AS brand_slug`;

const mapVariant = (r) => ({ ...r, ex_factory_price: toNum(r.ex_factory_price) });

/** Variant-level filters only; offer-level filters are applied by the service. */
async function searchVariants(f = {}) {
    const where = ['v.is_active'];
    const params = [];
    const add = (sql, value) => { params.push(value); where.push(sql.replace('?', `$${params.length}`)); };

    if (f.q) add(`(b.name || ' ' || m.name || ' ' || v.variant_name) ILIKE ?`, `%${f.q}%`);
    if (f.brand) add('b.slug = ?', f.brand);
    if (f.model) add('m.slug = ?', f.model);
    if (f.variant) add('v.slug = ?', f.variant);
    if (f.body_type) add('m.body_type = ?', f.body_type);
    if (f.transmission) add('v.transmission = ?', f.transmission);
    if (f.fuel_type) add('v.fuel_type = ?', f.fuel_type);
    if (f.min_price != null) add('v.ex_factory_price >= ?', f.min_price);
    if (f.max_price != null) add('v.ex_factory_price <= ?', f.max_price);

    const { rows } = await pool.query(`
        SELECT ${VARIANT_COLUMNS}
        FROM car_variants v
        JOIN car_models m ON m.id = v.model_id
        JOIN car_brands b ON b.id = m.brand_id
        WHERE ${where.join(' AND ')}
        ORDER BY b.name, m.name, v.ex_factory_price NULLS LAST`, params);
    return rows.map(mapVariant);
}

async function getVariantBySlug(slug) {
    const { rows } = await pool.query(`
        SELECT ${VARIANT_COLUMNS}, v.specifications, m.description AS model_description,
               m.launch_year
        FROM car_variants v
        JOIN car_models m ON m.id = v.model_id
        JOIN car_brands b ON b.id = m.brand_id
        WHERE v.slug = $1 AND v.is_active`, [slug]);
    return rows[0] ? mapVariant(rows[0]) : null;
}

/** Active variants by id or slug (order not guaranteed — callers reorder). */
async function getVariantsByKeys({ ids = [], slugs = [] }) {
    if (!ids.length && !slugs.length) return [];
    const { rows } = await pool.query(`
        SELECT ${VARIANT_COLUMNS}
        FROM car_variants v
        JOIN car_models m ON m.id = v.model_id
        JOIN car_brands b ON b.id = m.brand_id
        WHERE v.is_active AND (v.id = ANY($1::int[]) OR v.slug = ANY($2::text[]))`, [ids, slugs]);
    return rows.map(mapVariant);
}

async function getSiblingVariants(modelId, excludeId) {
    const { rows } = await pool.query(`
        SELECT v.id, v.slug, v.variant_name, v.model_year, v.transmission, v.ex_factory_price
        FROM car_variants v
        WHERE v.model_id = $1 AND v.id <> $2 AND v.is_active
        ORDER BY v.ex_factory_price NULLS LAST`, [modelId, excludeId]);
    return rows.map(mapVariant);
}

/** Live public offers for the given variants, with the dealer evidence the Deal Score needs. */
async function getLiveOffers(variantIds, { city } = {}) {
    if (!variantIds.length) return [];
    const params = [variantIds];
    let cityClause = '';
    if (city) { params.push(city); cityClause = `AND LOWER(o.city) = LOWER($${params.length})`; }

    const { rows } = await pool.query(`
        SELECT o.id, o.variant_id, o.city, o.colour, o.base_price, o.discount_amount,
               o.additional_charges, o.insurance_cost, o.registration_cost, o.other_costs,
               o.other_costs_note, o.booking_amount, o.booking_refundable, o.payment_terms,
               o.refund_policy, o.availability_status, o.delivery_estimate_days, o.offer_expiry,
               o.verification_status, o.is_sponsored, o.is_demo, o.updated_at,
               d.id AS dealer_id, d.business_name, d.slug AS dealer_slug, d.city AS dealer_city,
               d.dealership_type, d.verification_status AS dealer_verification_status,
               d.is_demo AS dealer_is_demo, d.phone AS dealer_phone,
               COALESCE(rv.review_count, 0)::int    AS review_count,
               rv.avg_rating,
               COALESCE(eq.enquiry_count, 0)::int   AS enquiry_count,
               COALESCE(eq.responded_count, 0)::int AS responded_count
        FROM dealer_offers o
        JOIN dealers d ON d.id = o.dealer_id
        LEFT JOIN (SELECT dealer_id, COUNT(*) AS review_count, AVG(rating) AS avg_rating
                   FROM dealer_reviews GROUP BY dealer_id) rv ON rv.dealer_id = d.id
        LEFT JOIN (SELECT dealer_id, COUNT(*) AS enquiry_count, COUNT(responded_at) AS responded_count
                   FROM enquiries GROUP BY dealer_id) eq ON eq.dealer_id = d.id
        WHERE o.variant_id = ANY($1) AND ${LIVE_OFFER_SQL} ${cityClause}
        ORDER BY o.id`, params);

    return rows.map((r) => ({
        ...r,
        base_price: toNum(r.base_price),
        discount_amount: toNum(r.discount_amount),
        additional_charges: toNum(r.additional_charges),
        insurance_cost: toNum(r.insurance_cost),
        registration_cost: toNum(r.registration_cost),
        other_costs: toNum(r.other_costs),
        booking_amount: toNum(r.booking_amount),
        avg_rating: r.avg_rating === null ? null : Number(r.avg_rating),
    }));
}

async function getLiveOfferById(offerId) {
    const { rows } = await pool.query(`
        SELECT o.id, o.variant_id, o.dealer_id, d.owner_user_id
        FROM dealer_offers o JOIN dealers d ON d.id = o.dealer_id
        WHERE o.id = $1 AND ${LIVE_OFFER_SQL}`, [offerId]);
    return rows[0] || null;
}

async function incrementOfferViews(offerIds) {
    if (!offerIds.length) return;
    await pool.query('UPDATE dealer_offers SET view_count = view_count + 1 WHERE id = ANY($1)', [offerIds]);
}

/** Active admin-configured weights, falling back to the engine defaults. */
async function getActiveWeights() {
    try {
        const { rows } = await pool.query(
            'SELECT version, weights FROM scoring_config WHERE is_active LIMIT 1');
        if (rows[0]) return { version: rows[0].version, weights: rows[0].weights };
    } catch (err) {
        // Table missing (migrations not yet run) — fall through to defaults.
    }
    return { version: 'default', weights: { ...DEFAULT_WEIGHTS } };
}

module.exports = {
    LAUNCH_CITIES,
    listBrands,
    listModels,
    listVariantsForModel,
    listCities,
    getStats,
    searchVariants,
    getVariantBySlug,
    getVariantsByKeys,
    getSiblingVariants,
    getLiveOffers,
    getLiveOfferById,
    incrementOfferViews,
    getActiveWeights,
};
