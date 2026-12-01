const {
    scoreOffers, computeCost, normaliseWeights, DealScoreValidationError, SCORING_VERSION,
} = require('../services/dealScore');

const NOW = new Date('2026-12-01T00:00:00Z');

const complete = (overrides = {}) => ({
    id: 1,
    base_price: 5_000_000,
    discount_amount: 0,
    additional_charges: 20_000,
    insurance_cost: 90_000,
    registration_cost: 100_000,
    other_costs: 0,
    booking_amount: 500_000,
    booking_refundable: true,
    availability_status: 'in_stock',
    delivery_estimate_days: 2,
    dealer: { verification_status: 'verified', review_count: 4, avg_rating: 4.5, enquiry_count: 10, responded_count: 9 },
    ...overrides,
});

describe('computeCost', () => {
    test('sums every disclosed component and subtracts the discount', () => {
        const c = computeCost(complete({ discount_amount: 50_000, other_costs: 10_000 }));
        expect(c.disclosed_total).toBe(5_000_000 - 50_000 + 20_000 + 90_000 + 100_000 + 10_000);
        expect(c.is_complete).toBe(true);
        expect(c.missing_fields).toEqual([]);
    });

    test('keeps unknown costs as null and reports them, never as zero', () => {
        const c = computeCost(complete({ registration_cost: null, insurance_cost: undefined }));
        expect(c.registration_cost).toBeNull();
        expect(c.insurance_cost).toBeNull();
        expect(c.is_complete).toBe(false);
        expect(c.missing_fields).toEqual(expect.arrayContaining(['registration_cost', 'insurance_cost']));
    });
});

describe('scoreOffers', () => {
    test('returns ranked results with version, timestamp and an explanation', () => {
        const results = scoreOffers([
            complete({ id: 'a', base_price: 5_200_000, availability_status: 'on_order', delivery_estimate_days: 45 }),
            complete({ id: 'b' }),
        ], { now: NOW });

        expect(results.map((r) => r.offer_id)).toEqual(['b', 'a']);
        expect(results[0].rank).toBe(1);
        expect(results[0].scoring_version).toBe(SCORING_VERSION);
        expect(results[0].calculated_at).toBe(NOW.toISOString());
        expect(results[0].explanation).toMatch(/^Ranked #1 because/);
        expect(results[0].total_score).toBeGreaterThan(results[1].total_score);
        for (const r of results) {
            expect(r.total_score).toBeGreaterThanOrEqual(0);
            expect(r.total_score).toBeLessThanOrEqual(100);
        }
    });

    test('cheapest scores 100 on cost; each 1% above it loses 10 points', () => {
        const [cheap, dear] = scoreOffers([
            complete({ id: 1 }),
            complete({ id: 2, base_price: 5_000_000 + 52_100 }), // total 5,262,100 vs 5,210,000 → +1%
        ], { now: NOW }).sort((x, y) => x.offer_id - y.offer_id);
        expect(cheap.factors.cost.score).toBe(100);
        expect(dear.factors.cost.score).toBeCloseTo(90, 0);
    });

    test('hiding a cost never makes an offer look cheaper', () => {
        const results = scoreOffers([
            complete({ id: 'open', registration_cost: 100_000 }),
            complete({ id: 'hidden', registration_cost: null }),
        ], { now: NOW });
        const hidden = results.find((r) => r.offer_id === 'hidden');
        const open = results.find((r) => r.offer_id === 'open');

        expect(hidden.cost.estimated_total).toBe(open.cost.estimated_total); // estimated at peer max
        expect(hidden.is_estimated).toBe(true);
        expect(hidden.factors.cost.estimated).toBe(true);
        expect(hidden.missing_data.join(' ')).toMatch(/Registration not provided/);
        expect(hidden.explanation).toMatch(/estimate/);
        expect(hidden.total_score).toBeLessThanOrEqual(open.total_score);
    });

    test('unknown availability and delivery earn no points and are reported', () => {
        const [r] = scoreOffers([complete({ availability_status: null, delivery_estimate_days: null })], { now: NOW });
        expect(r.factors.availability.score).toBe(0);
        expect(r.factors.delivery.score).toBe(0);
        expect(r.missing_data.join(' ')).toMatch(/Availability not stated/);
        expect(r.missing_data.join(' ')).toMatch(/Delivery time not stated/);
    });

    test('a dealer without enough history gets no reliability score; its weight is redistributed', () => {
        const [r] = scoreOffers([complete({ dealer: { verification_status: 'verified', review_count: 1, avg_rating: 5 } })], { now: NOW });
        expect(r.factors.reliability.score).toBeNull();
        expect(r.factors.reliability.effective_weight).toBe(0);
        expect(r.is_estimated).toBe(true);
        const sum = Object.values(r.factors).reduce((s, f) => s + f.effective_weight, 0);
        expect(sum).toBeCloseTo(100, 0);
    });

    test('unverified dealers score 0 on reliability', () => {
        const [r] = scoreOffers([complete({ dealer: { verification_status: 'pending', review_count: 10, avg_rating: 5 } })], { now: NOW });
        expect(r.factors.reliability.score).toBe(0);
    });

    test('sponsored offers are scored exactly like unsponsored ones', () => {
        const plain = scoreOffers([complete({ id: 1 }), complete({ id: 2, base_price: 5_100_000 })], { now: NOW });
        const sponsored = scoreOffers([complete({ id: 1 }), complete({ id: 2, base_price: 5_100_000, is_sponsored: true })], { now: NOW });
        expect(sponsored).toEqual(plain);
    });

    test('custom weights change the ranking', () => {
        const offers = [
            complete({ id: 'cheap-slow', availability_status: 'on_order', delivery_estimate_days: 60 }),
            complete({ id: 'fast-dear', base_price: 5_400_000 }),
        ];
        const costOnly = scoreOffers(offers, { weights: { cost: 100, availability: 0, delivery: 0, reliability: 0, flexibility: 0 }, now: NOW });
        const speedOnly = scoreOffers(offers, { weights: { cost: 0, availability: 50, delivery: 50, reliability: 0, flexibility: 0 }, now: NOW });
        expect(costOnly[0].offer_id).toBe('cheap-slow');
        expect(speedOnly[0].offer_id).toBe('fast-dear');
    });

    test('a single offer is scored without errors', () => {
        const [r] = scoreOffers([complete()], { now: NOW });
        expect(r.rank).toBe(1);
        expect(r.factors.cost.score).toBe(100);
    });

    test('empty input returns an empty list', () => {
        expect(scoreOffers([], { now: NOW })).toEqual([]);
    });

    test('rejects invalid input with every error listed', () => {
        expect.assertions(4);
        try {
            scoreOffers([{ id: 1, base_price: -5, insurance_cost: 'abc', availability_status: 'maybe' }]);
        } catch (err) {
            expect(err).toBeInstanceOf(DealScoreValidationError);
            expect(err.errors.join(' ')).toMatch(/base_price/);
            expect(err.errors.join(' ')).toMatch(/insurance_cost/);
            expect(err.errors.join(' ')).toMatch(/availability_status/);
        }
    });

    test('rejects a discount larger than the base price', () => {
        expect(() => scoreOffers([complete({ discount_amount: 6_000_000 })])).toThrow(/discount_amount/);
    });
});

describe('normaliseWeights', () => {
    test('rejects negative or all-zero weights', () => {
        expect(() => normaliseWeights({ cost: -1, availability: 1, delivery: 1, reliability: 1, flexibility: 1 })).toThrow();
        expect(() => normaliseWeights({ cost: 0, availability: 0, delivery: 0, reliability: 0, flexibility: 0 })).toThrow();
    });
});
