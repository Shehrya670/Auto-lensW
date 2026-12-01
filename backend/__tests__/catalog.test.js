process.env.JWT_SECRET = 'test-secret';

const request = require('supertest');
const jwt = require('jsonwebtoken');

jest.mock('../db', () => ({ query: jest.fn() }));
const pool = require('../db');
const app = require('../server');

const token = (user_type, id = 7) => jwt.sign({ user: { id, user_type } }, 'test-secret');

const VARIANT = {
    id: 1, slug: 'toyota-corolla-altis-1-6-x-cvt-2025', variant_name: 'Altis 1.6 X CVT', model_year: 2025,
    engine: '1.6L', engine_cc: 1598, transmission: 'cvt', fuel_type: 'petrol', seating_capacity: 5,
    ex_factory_price: '6700000', price_effective_date: null, price_source: 'DEMO', price_is_demo: true,
    image_url: null, model_id: 3, model_name: 'Corolla', model_slug: 'toyota-corolla', body_type: 'sedan',
    model_image_url: null, brand_name: 'Toyota', brand_slug: 'toyota', specifications: { features: [] },
    model_description: null, launch_year: 2014,
};

const offer = (id, over = {}) => ({
    id, variant_id: 1, city: 'Islamabad', colour: 'White', base_price: '6700000', discount_amount: '0',
    additional_charges: '20000', insurance_cost: '120000', registration_cost: '150000', other_costs: '0',
    other_costs_note: null, booking_amount: '700000', booking_refundable: true, payment_terms: 'Full payment',
    refund_policy: null, availability_status: 'in_stock', delivery_estimate_days: 2,
    offer_expiry: '2027-01-01T00:00:00Z', verification_status: 'verified', is_sponsored: false, is_demo: true,
    updated_at: '2026-12-01T00:00:00Z', dealer_id: 10 + id, business_name: `Dealer ${id} (Demo)`,
    dealer_slug: `dealer-${id}`, dealer_city: 'Islamabad', dealership_type: 'independent',
    dealer_verification_status: 'verified', dealer_is_demo: true, dealer_phone: null,
    review_count: 0, avg_rating: null, enquiry_count: 0, responded_count: 0, ...over,
});

/** Routes each SQL statement to a canned result by matching its text. */
function mockDb(routes) {
    pool.query.mockImplementation(async (sql) => {
        for (const [pattern, result] of routes) {
            if (pattern.test(sql)) return typeof result === 'function' ? result(sql) : result;
        }
        return { rows: [] };
    });
}

beforeEach(() => pool.query.mockReset());

describe('GET /api/catalog/cars', () => {
    test('rejects invalid filters with field-level errors', async () => {
        const res = await request(app).get('/api/catalog/cars').query({ sort: 'cheapest', fuel_type: 'steam', page: 0 });
        expect(res.status).toBe(400);
        const fields = res.body.errors.map((e) => e.field);
        expect(fields).toEqual(expect.arrayContaining(['sort', 'fuel_type', 'page']));
        expect(pool.query).not.toHaveBeenCalled();
    });

    test('rejects min_price greater than max_price', async () => {
        const res = await request(app).get('/api/catalog/cars').query({ min_price: 9, max_price: 1 });
        expect(res.status).toBe(400);
    });

    test('returns scored listing summaries; incomplete pricing is flagged, not hidden', async () => {
        mockDb([
            [/FROM scoring_config/, { rows: [] }],
            [/FROM car_variants v\s+JOIN car_models/, { rows: [VARIANT] }],
            [/FROM dealer_offers o/, { rows: [offer(1), offer(2, { registration_cost: null, base_price: '6650000' })] }],
        ]);
        const res = await request(app).get('/api/catalog/cars').query({ brand: 'toyota', sort: 'lowest_total' });
        expect(res.status).toBe(200);
        expect(res.body.total).toBe(1);
        const car = res.body.cars[0];
        expect(car.offers.count).toBe(2);
        expect(car.offers.has_incomplete_pricing).toBe(true);
        // lowest_total only counts the offer that disclosed every cost
        expect(car.offers.lowest_total).toBe(6700000 + 20000 + 120000 + 150000);
        expect(car.price.is_demo).toBe(true);
        expect(res.body.scoring.weights.cost).toBe(35);
    });

    test('city filter hides variants without an offer in that city', async () => {
        mockDb([
            [/FROM car_variants v\s+JOIN car_models/, { rows: [VARIANT] }],
            [/FROM dealer_offers o/, { rows: [] }],
        ]);
        const res = await request(app).get('/api/catalog/cars').query({ city: 'Lahore' });
        expect(res.status).toBe(200);
        expect(res.body.cars).toEqual([]);
    });
});

describe('GET /api/catalog/cars/:slug', () => {
    test('404 for an unknown car', async () => {
        mockDb([]);
        const res = await request(app).get('/api/catalog/cars/does-not-exist');
        expect(res.status).toBe(404);
    });

    test('returns ranked offers with explanations, and labels sponsored offers without boosting them', async () => {
        mockDb([
            [/WHERE v\.slug = \$1/, { rows: [VARIANT] }],
            [/WHERE v\.model_id = \$1/, { rows: [] }],
            [/FROM dealer_offers o/, { rows: [
                offer(1, { is_sponsored: true, base_price: '6900000' }),
                offer(2),
            ] }],
        ]);
        const res = await request(app).get(`/api/catalog/cars/${VARIANT.slug}`);
        expect(res.status).toBe(200);
        expect(res.body.offers.map((o) => o.id)).toEqual([2, 1]);
        expect(res.body.offers[0].score.rank).toBe(1);
        expect(res.body.offers[0].score.explanation).toMatch(/Ranked #1/);
        expect(res.body.offers[1].is_sponsored).toBe(true);
        expect(res.body.offers[0].dealer.avg_rating).toBeNull(); // no evidence → no rating shown
        expect(res.body.cities).toEqual(['Islamabad']);
    });
});

describe('/api/v1 deal score', () => {
    test('health', async () => {
        const res = await request(app).get('/api/v1/health');
        expect(res.status).toBe(200);
        expect(res.body.status).toBe('ok');
    });

    test('scores posted offers', async () => {
        mockDb([[/FROM scoring_config/, { rows: [{ version: 'v1.0.0', weights: { cost: 35, availability: 25, delivery: 20, reliability: 10, flexibility: 10 } }] }]]);
        const res = await request(app).post('/api/v1/deal-score').send({
            offers: [
                { id: 'a', base_price: 5000000, availability_status: 'in_stock', delivery_estimate_days: 1 },
                { id: 'b', base_price: 5200000, availability_status: 'on_order', delivery_estimate_days: 50 },
            ],
        });
        expect(res.status).toBe(200);
        expect(res.body.results[0].offer_id).toBe('a');
        expect(res.body.results[0].missing_data.length).toBeGreaterThan(0);
        expect(res.body.weights_version).toBe('v1.0.0');
    });

    test('400 with every validation error', async () => {
        const res = await request(app).post('/api/v1/deal-score').send({ offers: [{ id: 1, base_price: 'abc' }] });
        expect(res.status).toBe(400);
        expect(res.body.errors.join(' ')).toMatch(/base_price/);
    });

    test('400 for duplicate ids or empty input', async () => {
        expect((await request(app).post('/api/v1/deal-score').send({ offers: [] })).status).toBe(400);
        const dup = await request(app).post('/api/v1/deal-score')
            .send({ offers: [{ id: 1, base_price: 1 }, { id: 1, base_price: 2 }] });
        expect(dup.status).toBe(400);
    });
});

describe('POST /api/enquiries', () => {
    test('401 without a token', async () => {
        const res = await request(app).post('/api/enquiries').send({ offer_id: 1 });
        expect(res.status).toBe(401);
    });

    test('403 for dealer accounts', async () => {
        const res = await request(app).post('/api/enquiries').set('x-auth-token', token('dealer')).send({ offer_id: 1 });
        expect(res.status).toBe(403);
    });

    test('404 when the offer is not live', async () => {
        mockDb([]);
        const res = await request(app).post('/api/enquiries').set('x-auth-token', token('buyer')).send({ offer_id: 99 });
        expect(res.status).toBe(404);
    });

    test('409 when an open enquiry already exists', async () => {
        mockDb([
            [/WHERE o\.id = \$1/, { rows: [{ id: 5, variant_id: 1, dealer_id: 3, owner_user_id: 20 }] }],
            [/SELECT id FROM enquiries/, { rows: [{ id: 44 }] }],
        ]);
        const res = await request(app).post('/api/enquiries').set('x-auth-token', token('buyer')).send({ offer_id: 5 });
        expect(res.status).toBe(409);
        expect(res.body.enquiry_id).toBe(44);
    });

    test('201 creates the enquiry using the dealer and variant from the offer, and notifies the dealer', async () => {
        const calls = [];
        mockDb([
            [/WHERE o\.id = \$1/, { rows: [{ id: 5, variant_id: 1, dealer_id: 3, owner_user_id: 20 }] }],
            [/SELECT id FROM enquiries/, { rows: [] }],
            [/INSERT INTO enquiries/, { rows: [{ id: 101, status: 'new', enquiry_type: 'quotation' }] }],
            [/INSERT INTO notifications/, { rows: [] }],
        ]);
        const original = pool.query.getMockImplementation();
        pool.query.mockImplementation(async (sql, params) => { calls.push([sql, params]); return original(sql, params); });

        const res = await request(app).post('/api/enquiries').set('x-auth-token', token('buyer', 7))
            .send({ offer_id: 5, dealer_id: 999, message: 'Final price?' });
        expect(res.status).toBe(201);
        expect(res.body.enquiry.id).toBe(101);

        const insert = calls.find(([sql]) => /INSERT INTO enquiries/.test(sql));
        expect(insert[1].slice(0, 4)).toEqual([7, 3, 1, 5]); // body dealer_id ignored
        const notify = calls.find(([sql]) => /INSERT INTO notifications/.test(sql));
        expect(notify[1][0]).toBe(20);
    });

    test('400 for a missing offer_id', async () => {
        const res = await request(app).post('/api/enquiries').set('x-auth-token', token('buyer')).send({});
        expect(res.status).toBe(400);
    });
});
