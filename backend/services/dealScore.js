/**
 * DriveDeal Deal Intelligence Engine — transparent 0–100 Deal Score.
 *
 * Pure functions only (no I/O). Offers passed to scoreOffers() must all be for
 * the SAME exact car variant; scores are relative to that peer group.
 *
 * Factor rules (each factor scores 0–100, then the weighted average is taken):
 *   cost         Estimated total purchase cost. The cheapest peer scores 100;
 *                every 1% above the cheapest costs 10 points.
 *   availability in_stock 100 · incoming 70 · on_order 40 · unavailable 0.
 *   delivery     0 days = 100, falling linearly to 0 at 60+ days.
 *   reliability  Only scored with enough evidence (>= 3 reviews or >= 5
 *                enquiries). Otherwise it is left out and its weight is shared
 *                among the other factors — no dealer gets a reliability score
 *                it has not earned evidence for.
 *   flexibility  60% booking amount (0% of price = 100, 50%+ = 0) and
 *                40% refundability (refundable 100, non-refundable 0).
 *
 * Missing data is never treated as if it were known:
 *   - Unknown availability / delivery / booking terms earn 0 points for that
 *     part and are listed in missing_data.
 *   - An undisclosed cost is estimated conservatively at the HIGHEST value any
 *     peer disclosed for that cost (an undisclosed discount counts as none),
 *     so hiding a cost can never make an offer look cheaper.
 *   - Any estimate marks the whole score as is_estimated.
 *
 * Sponsorship (is_sponsored) is deliberately not read anywhere in this file.
 */

const SCORING_VERSION = 'v1.0.0';

const FACTORS = ['cost', 'availability', 'delivery', 'reliability', 'flexibility'];
const DEFAULT_WEIGHTS = Object.freeze({ cost: 35, availability: 25, delivery: 20, reliability: 10, flexibility: 10 });

const COST_FIELDS = Object.freeze({
    discount_amount: 'Discount',
    additional_charges: 'Additional charges',
    insurance_cost: 'Insurance',
    registration_cost: 'Registration',
    other_costs: 'Other disclosed costs',
});

const AVAILABILITY_SCORES = Object.freeze({ in_stock: 100, incoming: 70, on_order: 40, unavailable: 0 });
const DELIVERY_ZERO_POINT_DAYS = 60;
const COST_POINTS_PER_PERCENT = 10;
const BOOKING_ZERO_POINT_RATIO = 0.5;
const MIN_REVIEWS = 3;
const MIN_ENQUIRIES = 5;

class DealScoreValidationError extends Error {
    constructor(errors) {
        super(`Invalid offer data: ${errors.join('; ')}`);
        this.name = 'DealScoreValidationError';
        this.errors = errors;
    }
}

const clamp = (n, lo = 0, hi = 100) => Math.min(hi, Math.max(lo, n));
const round1 = (n) => Math.round(n * 10) / 10;

/** null/undefined/'' → null; anything else must be a finite number. */
function numOrNull(value) {
    if (value === null || value === undefined || value === '') return null;
    const n = Number(value);
    return Number.isFinite(n) ? n : NaN;
}

function normaliseWeights(weights = DEFAULT_WEIGHTS) {
    const errors = [];
    const out = {};
    for (const f of FACTORS) {
        const w = Number(weights[f]);
        if (!Number.isFinite(w) || w < 0) errors.push(`weight "${f}" must be a number >= 0`);
        out[f] = w;
    }
    const sum = FACTORS.reduce((s, f) => s + (out[f] || 0), 0);
    if (!errors.length && sum <= 0) errors.push('weights must not all be zero');
    if (errors.length) throw new DealScoreValidationError(errors);
    return out;
}

function validateOffer(offer, index) {
    const errors = [];
    const label = `offer[${index}]`;
    if (!offer || typeof offer !== 'object') return [`${label} must be an object`];
    if (offer.id === undefined || offer.id === null) errors.push(`${label}.id is required`);
    const base = numOrNull(offer.base_price);
    if (base === null || Number.isNaN(base) || base <= 0) errors.push(`${label}.base_price must be a positive number`);
    for (const field of [...Object.keys(COST_FIELDS), 'booking_amount', 'delivery_estimate_days']) {
        const v = numOrNull(offer[field]);
        if (Number.isNaN(v) || (v !== null && v < 0)) errors.push(`${label}.${field} must be a number >= 0 or null`);
    }
    const discount = numOrNull(offer.discount_amount);
    if (base > 0 && discount > base) errors.push(`${label}.discount_amount cannot exceed base_price`);
    if (offer.availability_status != null && !(offer.availability_status in AVAILABILITY_SCORES)) {
        errors.push(`${label}.availability_status must be one of ${Object.keys(AVAILABILITY_SCORES).join(', ')}`);
    }
    if (offer.booking_refundable != null && typeof offer.booking_refundable !== 'boolean') {
        errors.push(`${label}.booking_refundable must be true, false or null`);
    }
    return errors;
}

/**
 * Cost breakdown for one offer, without any peer-based estimation.
 * disclosed_total = base − known discount + every known charge.
 */
function computeCost(offer) {
    const base = numOrNull(offer.base_price);
    const items = {};
    const missing = [];
    for (const field of Object.keys(COST_FIELDS)) {
        const v = numOrNull(offer[field]);
        items[field] = v;
        if (v === null) missing.push(field);
    }
    const disclosedTotal = base
        - (items.discount_amount || 0)
        + (items.additional_charges || 0)
        + (items.insurance_cost || 0)
        + (items.registration_cost || 0)
        + (items.other_costs || 0);
    return {
        base_price: base,
        ...items,
        disclosed_total: disclosedTotal,
        missing_fields: missing,
        is_complete: missing.length === 0,
    };
}

function scoreReliability(dealer = {}) {
    if (dealer.verification_status && dealer.verification_status !== 'verified') {
        return { score: 0, note: 'Dealer is not verified' };
    }
    const reviews = Number(dealer.review_count) || 0;
    const enquiries = Number(dealer.enquiry_count) || 0;
    const parts = [];
    const notes = [];
    if (reviews >= MIN_REVIEWS && Number.isFinite(Number(dealer.avg_rating))) {
        parts.push(clamp(((Number(dealer.avg_rating) - 1) / 4) * 100));
        notes.push(`${Number(dealer.avg_rating).toFixed(1)}★ from ${reviews} reviews`);
    }
    if (enquiries >= MIN_ENQUIRIES) {
        const rate = clamp((Number(dealer.responded_count) || 0) / enquiries, 0, 1);
        parts.push(rate * 100);
        notes.push(`${Math.round(rate * 100)}% enquiry response rate`);
    }
    if (!parts.length) return { score: null, note: 'Not enough history yet to rate this dealer' };
    return { score: parts.reduce((a, b) => a + b, 0) / parts.length, note: notes.join(', ') };
}

function buildExplanation(rank, factors, cost, isCheapest) {
    const strengths = [];
    const f = factors;
    if (f.availability.score === 100) strengths.push([f.availability.weighted, 'the car is in stock now']);
    else if (f.availability.score === 70) strengths.push([f.availability.weighted, 'stock is arriving soon']);
    if (isCheapest) strengths.push([f.cost.weighted + 1, 'it has the lowest total purchase cost']);
    else if (f.cost.score >= 80) strengths.push([f.cost.weighted, 'the total purchase cost is competitive']);
    if (f.delivery.score !== null && f.delivery.score >= 90) strengths.push([f.delivery.weighted, 'delivery is almost immediate']);
    else if (f.delivery.score !== null && f.delivery.score >= 65) strengths.push([f.delivery.weighted, 'delivery is quick']);
    if (f.flexibility.score >= 70) strengths.push([f.flexibility.weighted, 'the booking terms are flexible']);
    if (f.reliability.score !== null && f.reliability.score >= 80) strengths.push([f.reliability.weighted, 'the dealer has a strong track record']);

    const top = strengths.sort((a, b) => b[0] - a[0]).slice(0, 3).map((s) => s[1]);
    const joined = top.length <= 1 ? (top[0] || '') : `${top.slice(0, -1).join(', ')} and ${top[top.length - 1]}`;

    let sentence;
    if (!top.length) sentence = 'No factor stands out for this offer compared with the others for this car.';
    else if (rank === 1) sentence = `Ranked #1 because ${joined}.`;
    else sentence = `Scores well because ${joined}.`;

    const weakest = FACTORS
        .filter((k) => factors[k].score !== null && factors[k].score < 40)
        .sort((a, b) => factors[a].score - factors[b].score)[0];
    const weakText = {
        cost: 'a higher total purchase cost',
        availability: 'uncertain or limited availability',
        delivery: 'a long or undisclosed delivery time',
        flexibility: 'a large or non-refundable booking amount',
        reliability: 'a weak dealer track record',
    };
    if (weakest) sentence += ` Held back by ${weakText[weakest]}.`;
    if (!cost.is_complete) sentence += ' Some costs were not disclosed, so this score is an estimate.';
    return sentence;
}

/**
 * Score a peer group of offers for one variant.
 * @param {object[]} offers  offer rows (see validateOffer); optional offer.dealer
 *                           = { verification_status, review_count, avg_rating,
 *                               enquiry_count, responded_count }
 * @param {{weights?: object, now?: Date}} options
 * @returns {object[]} results sorted by rank (1 = best)
 */
function scoreOffers(offers, { weights = DEFAULT_WEIGHTS, now = new Date() } = {}) {
    if (!Array.isArray(offers)) throw new DealScoreValidationError(['offers must be an array']);
    const errors = offers.flatMap((o, i) => validateOffer(o, i));
    if (errors.length) throw new DealScoreValidationError(errors);
    const w = normaliseWeights(weights);
    if (!offers.length) return [];

    const costs = offers.map(computeCost);

    // Conservative estimate for undisclosed costs: highest value any peer disclosed.
    const peerMax = {};
    for (const field of Object.keys(COST_FIELDS)) {
        const known = costs.map((c) => c[field]).filter((v) => v !== null);
        peerMax[field] = field === 'discount_amount' ? 0 : (known.length ? Math.max(...known) : 0);
    }
    const estimatedTotals = costs.map((c) => {
        let total = c.disclosed_total;
        for (const field of c.missing_fields) {
            if (field !== 'discount_amount') total += peerMax[field];
        }
        return total;
    });
    const cheapest = Math.min(...estimatedTotals);

    const results = offers.map((offer, i) => {
        const cost = costs[i];
        const missing = [];

        for (const field of cost.missing_fields) {
            const label = COST_FIELDS[field];
            if (field === 'discount_amount') missing.push(`${label} not provided — treated as no discount.`);
            else if (peerMax[field] > 0) missing.push(`${label} not provided — estimated at PKR ${peerMax[field].toLocaleString('en-US')}, the highest value disclosed by other dealers for this car.`);
            else missing.push(`${label} not provided and no other dealer disclosed it — excluded from the total.`);
        }

        // cost
        const pctAbove = cheapest > 0 ? ((estimatedTotals[i] - cheapest) / cheapest) * 100 : 0;
        const costScore = clamp(100 - pctAbove * COST_POINTS_PER_PERCENT);

        // availability
        const avail = offer.availability_status ?? null;
        const availScore = avail === null ? 0 : AVAILABILITY_SCORES[avail];
        if (avail === null) missing.push('Availability not stated — scored 0 for availability.');

        // delivery
        const days = numOrNull(offer.delivery_estimate_days);
        const deliveryScore = days === null ? 0 : clamp(100 - (days / DELIVERY_ZERO_POINT_DAYS) * 100);
        if (days === null) missing.push('Delivery time not stated — scored 0 for delivery.');

        // reliability
        const reliability = scoreReliability(offer.dealer);

        // flexibility
        const booking = numOrNull(offer.booking_amount);
        const bookingPart = booking === null ? 0 : clamp(100 - (booking / cost.base_price / BOOKING_ZERO_POINT_RATIO) * 100);
        if (booking === null) missing.push('Booking amount not stated — scored 0 for that part of booking flexibility.');
        const refundable = offer.booking_refundable ?? null;
        const refundPart = refundable === null ? 0 : refundable ? 100 : 0;
        if (refundable === null) missing.push('Refund policy not stated — scored 0 for refundability.');
        const flexScore = 0.6 * bookingPart + 0.4 * refundPart;

        const raw = {
            cost: { score: costScore, note: cost.is_complete ? null : 'Includes conservative estimates for undisclosed costs', estimated: !cost.is_complete },
            availability: { score: availScore, note: avail ? avail.replace('_', ' ') : 'Not stated', estimated: false },
            delivery: { score: deliveryScore, note: days === null ? 'Not stated' : `${days} day${days === 1 ? '' : 's'}`, estimated: false },
            reliability: { score: reliability.score, note: reliability.note, estimated: false },
            flexibility: { score: flexScore, note: null, estimated: false },
        };

        // Weighted average over the factors that have a score.
        const active = FACTORS.filter((f) => raw[f].score !== null);
        const activeWeight = active.reduce((s, f) => s + w[f], 0);
        let total = 0;
        const factors = {};
        for (const f of FACTORS) {
            const s = raw[f].score;
            const effectiveWeight = s === null || activeWeight === 0 ? 0 : (w[f] / activeWeight) * 100;
            const weighted = s === null ? 0 : (s * effectiveWeight) / 100;
            total += weighted;
            factors[f] = {
                score: s === null ? null : round1(s),
                weight: w[f],
                effective_weight: round1(effectiveWeight),
                weighted: round1(weighted),
                note: raw[f].note,
                estimated: raw[f].estimated,
            };
        }

        return {
            offer_id: offer.id,
            total_score: round1(clamp(total)),
            factors,
            cost: { ...cost, estimated_total: estimatedTotals[i] },
            missing_data: missing,
            is_estimated: !cost.is_complete || missing.length > 0 || reliability.score === null,
            _isCheapest: estimatedTotals[i] === cheapest,
        };
    });

    results.sort((a, b) =>
        b.total_score - a.total_score
        || a.cost.estimated_total - b.cost.estimated_total
        || String(a.offer_id).localeCompare(String(b.offer_id), undefined, { numeric: true }));

    const calculatedAt = now.toISOString();
    return results.map((r, idx) => {
        const { _isCheapest, ...rest } = r;
        return {
            ...rest,
            rank: idx + 1,
            explanation: buildExplanation(idx + 1, r.factors, r.cost, _isCheapest && offers.length > 1),
            scoring_version: SCORING_VERSION,
            calculated_at: calculatedAt,
        };
    });
}

module.exports = {
    SCORING_VERSION,
    DEFAULT_WEIGHTS,
    FACTORS,
    COST_FIELDS,
    DealScoreValidationError,
    computeCost,
    normaliseWeights,
    scoreOffers,
};
