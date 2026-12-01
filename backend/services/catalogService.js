/**
 * Marketplace business logic: groups live offers by variant, scores each peer
 * group with the Deal Score engine, builds listing summaries, sorts, pages.
 */
const repo = require('./catalogRepository');
const { scoreOffers, SCORING_VERSION } = require('./dealScore');

const SORTS = ['highest_score', 'lowest_total', 'fastest_delivery', 'available_now', 'most_offers', 'price_asc', 'price_desc'];
const AVAILABILITY_FILTERS = ['in_stock', 'has_offers'];

const nullsLast = (a, b, dir = 1) => {
    if (a === null && b === null) return 0;
    if (a === null) return 1;
    if (b === null) return -1;
    return (a - b) * dir;
};

const toEngineInput = (o) => ({
    ...o,
    dealer: {
        verification_status: o.dealer_verification_status,
        review_count: o.review_count,
        avg_rating: o.avg_rating,
        enquiry_count: o.enquiry_count,
        responded_count: o.responded_count,
    },
});

/** Public shape of an offer with its score. Never exposes owner IDs or raw stats we cannot back up. */
function presentOffer(o, s) {
    const hasRatingEvidence = o.review_count >= 3;
    const hasResponseEvidence = o.enquiry_count >= 5;
    return {
        id: o.id,
        variant_id: o.variant_id,
        city: o.city,
        colour: o.colour,
        dealer: {
            id: o.dealer_id,
            name: o.business_name,
            slug: o.dealer_slug,
            city: o.dealer_city,
            phone: o.dealer_phone,
            dealership_type: o.dealership_type,
            verification_status: o.dealer_verification_status,
            is_demo: o.dealer_is_demo,
            review_count: o.review_count,
            avg_rating: hasRatingEvidence ? Math.round(o.avg_rating * 10) / 10 : null,
            response_rate: hasResponseEvidence ? Math.round((o.responded_count / o.enquiry_count) * 100) : null,
        },
        cost: {
            base_price: s.cost.base_price,
            discount_amount: s.cost.discount_amount,
            additional_charges: s.cost.additional_charges,
            insurance_cost: s.cost.insurance_cost,
            registration_cost: s.cost.registration_cost,
            other_costs: s.cost.other_costs,
            other_costs_note: o.other_costs_note,
            disclosed_total: s.cost.disclosed_total,
            estimated_total: s.cost.estimated_total,
            is_complete: s.cost.is_complete,
            missing_fields: s.cost.missing_fields,
        },
        booking_amount: o.booking_amount,
        booking_refundable: o.booking_refundable,
        payment_terms: o.payment_terms,
        refund_policy: o.refund_policy,
        availability_status: o.availability_status,
        delivery_estimate_days: o.delivery_estimate_days,
        offer_expiry: o.offer_expiry,
        verification_status: o.verification_status,
        is_sponsored: o.is_sponsored,
        is_demo: o.is_demo,
        updated_at: o.updated_at,
        score: {
            total: s.total_score,
            rank: s.rank,
            factors: s.factors,
            explanation: s.explanation,
            missing_data: s.missing_data,
            is_estimated: s.is_estimated,
            scoring_version: s.scoring_version,
            calculated_at: s.calculated_at,
        },
    };
}

/** Scores one variant's offers and returns presented offers in rank order. */
function scoreGroup(offers, weights, now) {
    if (!offers.length) return [];
    const byId = new Map(offers.map((o) => [o.id, o]));
    return scoreOffers(offers.map(toEngineInput), { weights, now })
        .map((s) => presentOffer(byId.get(s.offer_id), s));
}

function summarise(variant, scored) {
    const complete = scored.filter((o) => o.cost.is_complete);
    const withDelivery = scored.filter((o) => o.delivery_estimate_days !== null);
    const best = scored[0] || null;
    return {
        id: variant.id,
        slug: variant.slug,
        brand: { name: variant.brand_name, slug: variant.brand_slug },
        model: { name: variant.model_name, slug: variant.model_slug, body_type: variant.body_type },
        variant_name: variant.variant_name,
        model_year: variant.model_year,
        engine: variant.engine,
        engine_cc: variant.engine_cc,
        transmission: variant.transmission,
        fuel_type: variant.fuel_type,
        seating_capacity: variant.seating_capacity,
        image_url: variant.image_url || variant.model_image_url || null,
        price: {
            ex_factory: variant.ex_factory_price,
            effective_date: variant.price_effective_date,
            source: variant.price_source,
            is_demo: variant.price_is_demo,
        },
        offers: {
            count: scored.length,
            in_stock_count: scored.filter((o) => o.availability_status === 'in_stock').length,
            // Lowest total among offers that disclosed every cost; null if none did.
            lowest_total: complete.length ? Math.min(...complete.map((o) => o.cost.disclosed_total)) : null,
            has_incomplete_pricing: complete.length < scored.length,
            best_score: best ? best.score.total : null,
            best_offer_id: best ? best.id : null,
            fastest_delivery_days: withDelivery.length
                ? Math.min(...withDelivery.map((o) => o.delivery_estimate_days)) : null,
            cities: [...new Set(scored.map((o) => o.city))].sort(),
            has_demo: scored.some((o) => o.is_demo || o.dealer.is_demo),
        },
    };
}

const SORTERS = {
    highest_score: (a, b) => nullsLast(a.offers.best_score, b.offers.best_score, -1) || b.offers.count - a.offers.count,
    lowest_total: (a, b) => nullsLast(a.offers.lowest_total, b.offers.lowest_total) || nullsLast(a.price.ex_factory, b.price.ex_factory),
    fastest_delivery: (a, b) => nullsLast(a.offers.fastest_delivery_days, b.offers.fastest_delivery_days) || nullsLast(a.offers.best_score, b.offers.best_score, -1),
    available_now: (a, b) => b.offers.in_stock_count - a.offers.in_stock_count || nullsLast(a.offers.best_score, b.offers.best_score, -1),
    most_offers: (a, b) => b.offers.count - a.offers.count || nullsLast(a.offers.best_score, b.offers.best_score, -1),
    price_asc: (a, b) => nullsLast(a.price.ex_factory, b.price.ex_factory),
    price_desc: (a, b) => nullsLast(a.price.ex_factory, b.price.ex_factory, -1),
};

async function searchCars(filters = {}, { now = new Date() } = {}) {
    const { sort = 'highest_score', page = 1, limit = 12, city, availability, max_delivery_days } = filters;
    const [variants, { weights, version }] = await Promise.all([repo.searchVariants(filters), repo.getActiveWeights()]);

    const offers = await repo.getLiveOffers(variants.map((v) => v.id), { city });
    const byVariant = new Map();
    for (const o of offers) {
        if (!byVariant.has(o.variant_id)) byVariant.set(o.variant_id, []);
        byVariant.get(o.variant_id).push(o);
    }

    let cars = variants.map((v) => summarise(v, scoreGroup(byVariant.get(v.id) || [], weights, now)));

    // Offer-level filters. Choosing a city means "has an offer in this city".
    if (city || availability === 'has_offers') cars = cars.filter((c) => c.offers.count > 0);
    if (availability === 'in_stock') cars = cars.filter((c) => c.offers.in_stock_count > 0);
    if (max_delivery_days != null) {
        cars = cars.filter((c) => c.offers.fastest_delivery_days !== null && c.offers.fastest_delivery_days <= max_delivery_days);
    }

    cars.sort(SORTERS[sort] || SORTERS.highest_score);
    const total = cars.length;
    const start = (page - 1) * limit;
    return {
        total,
        page,
        limit,
        total_pages: Math.max(1, Math.ceil(total / limit)),
        sort,
        cars: cars.slice(start, start + limit),
        scoring: { engine_version: SCORING_VERSION, weights_version: version, weights },
    };
}

/**
 * Listing summaries for specific variants (saved cars, recently viewed),
 * returned in the order of the keys given. Unknown or inactive keys are skipped.
 */
async function getSummaries({ ids = [], slugs = [] }, { now = new Date() } = {}) {
    const [variants, { weights }] = await Promise.all([repo.getVariantsByKeys({ ids, slugs }), repo.getActiveWeights()]);
    const offers = await repo.getLiveOffers(variants.map((v) => v.id));
    const byVariant = new Map();
    for (const o of offers) {
        if (!byVariant.has(o.variant_id)) byVariant.set(o.variant_id, []);
        byVariant.get(o.variant_id).push(o);
    }
    const summaries = variants.map((v) => summarise(v, scoreGroup(byVariant.get(v.id) || [], weights, now)));
    const order = ids.length ? ids.map(Number) : slugs;
    const key = ids.length ? (c) => c.id : (c) => c.slug;
    return summaries.sort((a, b) => order.indexOf(key(a)) - order.indexOf(key(b)));
}

async function getCarDetail(slug, { city, now = new Date() } = {}) {
    const variant = await repo.getVariantBySlug(slug);
    if (!variant) return null;

    const [siblings, allOffers, { weights, version }] = await Promise.all([
        repo.getSiblingVariants(variant.model_id, variant.id),
        repo.getLiveOffers([variant.id]),
        repo.getActiveWeights(),
    ]);
    // Cities come from every live offer so the city switcher always lists them all.
    const cities = [...new Set(allOffers.map((o) => o.city))].sort();
    const peerOffers = city ? allOffers.filter((o) => o.city.toLowerCase() === city.toLowerCase()) : allOffers;
    const scored = scoreGroup(peerOffers, weights, now);

    repo.incrementOfferViews(scored.map((o) => o.id)).catch(() => {});

    const summary = summarise(variant, scored);
    return {
        car: {
            ...summary,
            model: { ...summary.model, launch_year: variant.launch_year, description: variant.model_description },
            specifications: variant.specifications || {},
        },
        offers: scored,
        cities,
        siblings: siblings.map((s) => ({
            slug: s.slug, variant_name: s.variant_name, model_year: s.model_year,
            transmission: s.transmission, ex_factory_price: s.ex_factory_price,
        })),
        scoring: {
            engine_version: SCORING_VERSION,
            weights_version: version,
            weights,
            calculated_at: now.toISOString(),
            peer_group: city ? `Offers in ${city}` : 'All cities',
        },
    };
}

module.exports = { SORTS, AVAILABILITY_FILTERS, searchCars, getCarDetail, getSummaries, scoreGroup, summarise };
