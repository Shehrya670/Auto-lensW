process.env.JWT_SECRET = 'test-secret';

const request = require('supertest');
const jwt = require('jsonwebtoken');

jest.mock('../db', () => ({ query: jest.fn() }));
const pool = require('../db');
const app = require('../server');

const token = (user_type, id = 20) => jwt.sign({ user: { id, user_type } }, 'test-secret');
const D = token('dealer');
const inDays = (d) => new Date(Date.now() + d * 864e5).toISOString();
const DEALER = (status = 'verified') => ({ id: 5, owner_user_id: 20, business_name: 'Test Motors', city: 'Islamabad', verification_status: status, is_demo: false });

const calls = [];
function mockDb(routes) {
    pool.query.mockImplementation(async (sql, params) => {
        calls.push([sql, params]);
        for (const [pattern, result] of routes) if (pattern.test(sql)) return typeof result === 'function' ? result(sql, params) : result;
        return { rows: [] };
    });
}
beforeEach(() => { pool.query.mockReset(); calls.length = 0; });

const offer = { variant_id: 1, base_price: 5000000, offer_expiry: inDays(10) };

describe('dealer access', () => {
    test('only dealer accounts may use the portal', async () => {
        expect((await request(app).get('/api/dealer/stats')).status).toBe(401);
        expect((await request(app).get('/api/dealer/stats').set('x-auth-token', token('buyer'))).status).toBe(403);
    });

    test('a dealer without a dealership is asked to onboard', async () => {
        mockDb([[/FROM dealers WHERE owner_user_id/, { rows: [] }]]);
        const res = await request(app).get('/api/dealer/stats').set('x-auth-token', D);
        expect(res.status).toBe(409);
        expect(res.body.code).toBe('ONBOARDING_REQUIRED');
    });

    test('onboarding validates every required field and starts as pending', async () => {
        mockDb([]);
        const bad = await request(app).post('/api/dealer/onboarding').set('x-auth-token', D).send({ business_name: 'X' });
        expect(bad.status).toBe(400);
        expect(bad.body.errors.map((e) => e.field)).toEqual(expect.arrayContaining(['business_name', 'owner_name', 'phone', 'email', 'city', 'address', 'dealership_type']));

        mockDb([
            [/SELECT id FROM dealers WHERE owner_user_id/, { rows: [] }],
            [/SELECT slug FROM dealers/, { rows: [{ slug: 'test-motors' }] }],
            [/INSERT INTO dealers/, (sql, p) => ({ rows: [{ id: 9, business_name: p[1], slug: p[2], verification_status: 'pending' }] })],
        ]);
        const ok = await request(app).post('/api/dealer/onboarding').set('x-auth-token', D).send({
            business_name: 'Test Motors', owner_name: 'Sara Khan', phone: '+923001234567', email: 'shop@example.com',
            city: 'Islamabad', address: 'Plot 1, I-8 Markaz', dealership_type: 'independent',
        });
        expect(ok.status).toBe(201);
        expect(ok.body.dealer.slug).toBe('test-motors-2');
        expect(calls.find(([s]) => /INSERT INTO dealers/.test(s))[0]).toMatch(/'pending'/);
    });
});

describe('dealer offers', () => {
    test('pending dealers cannot publish', async () => {
        mockDb([[/FROM dealers WHERE owner_user_id/, { rows: [DEALER('pending')] }]]);
        const res = await request(app).post('/api/dealer/offers').set('x-auth-token', D).send({ ...offer, status: 'published' });
        expect(res.status).toBe(403);
        expect(res.body.error).toMatch(/awaiting verification/);
        expect(calls.some(([s]) => /INSERT INTO dealer_offers/.test(s))).toBe(false);
    });

    test('suspended dealers are read-only', async () => {
        mockDb([[/FROM dealers WHERE owner_user_id/, { rows: [DEALER('suspended')] }]]);
        const res = await request(app).post('/api/dealer/offers').set('x-auth-token', D).send(offer);
        expect(res.status).toBe(403);
        expect(res.body.code).toBe('DEALER_SUSPENDED');
    });

    test.each([
        [{ discount_amount: 6000000 }, /Discount cannot be larger/],
        [{ booking_amount: 6000000 }, /Booking amount cannot be larger/],
        [{ offer_expiry: inDays(-1) }, /must be in the future/],
        [{ offer_expiry: inDays(120) }, /at most 90 days/],
    ])('rejects inconsistent offers %o', async (patch, msg) => {
        mockDb([[/FROM dealers WHERE owner_user_id/, { rows: [DEALER()] }]]);
        const res = await request(app).post('/api/dealer/offers').set('x-auth-token', D).send({ ...offer, ...patch });
        expect(res.status).toBe(400);
        expect(res.body.error).toMatch(msg);
    });

    test('omitted costs are stored as NULL ("not provided"), never 0; new offers are unverified', async () => {
        mockDb([
            [/FROM dealers WHERE owner_user_id/, { rows: [DEALER()] }],
            [/FROM car_variants WHERE id/, { rows: [{ id: 1 }] }],
            [/INSERT INTO dealer_offers/, { rows: [{ id: 77 }] }],
            [/FROM dealer_offers o\s+JOIN car_variants/, { rows: [{ id: 77, status: 'draft', base_price: '5000000', offer_expiry: inDays(10) }] }],
        ]);
        const res = await request(app).post('/api/dealer/offers').set('x-auth-token', D).send(offer);
        expect(res.status).toBe(201);
        const [sql, params] = calls.find(([s]) => /INSERT INTO dealer_offers/.test(s));
        expect(sql).toMatch(/'unverified'/);
        // discount, additional, insurance, registration, other → params 7..11
        expect(params.slice(6, 11)).toEqual([null, null, null, null, null]);
    });

    test('illegal status transitions are refused', async () => {
        mockDb([
            [/FROM dealers WHERE owner_user_id/, { rows: [DEALER()] }],
            [/SELECT id, status, offer_expiry FROM dealer_offers/, { rows: [{ id: 3, status: 'expired', offer_expiry: inDays(5) }] }],
        ]);
        const res = await request(app).post('/api/dealer/offers/3/status').set('x-auth-token', D).send({ status: 'published' });
        expect(res.status).toBe(409);
    });

    test('every offer query is scoped to the signed-in dealer', async () => {
        mockDb([[/FROM dealers WHERE owner_user_id/, { rows: [DEALER()] }]]);
        await request(app).put('/api/dealer/offers/3').set('x-auth-token', D).send({ base_price: 1 });
        const lookup = calls.find(([s]) => /SELECT \* FROM dealer_offers WHERE id = \$1 AND dealer_id = \$2/.test(s));
        expect(lookup[1]).toEqual([3, 5]);
    });
});

describe('dealer leads', () => {
    const lead = { id: 11, status: 'new', offer_id: 2, model_name: 'Corolla', variant_name: 'Altis' };

    test('quotation total is computed on the server from the itemised amounts', async () => {
        mockDb([
            [/FROM dealers WHERE owner_user_id/, { rows: [DEALER()] }],
            [/WHERE e\.id = \$1 AND e\.dealer_id = \$2/, { rows: [lead] }],
            [/COUNT\(\*\)::int AS n FROM quotations/, { rows: [{ n: 0 }] }],
            [/SELECT buyer_id FROM enquiries/, { rows: [{ buyer_id: 7 }] }],
            [/WHERE e\.id = \$1$/m, { rows: [{ ...lead, status: 'quoted', buyer_name: 'B', quotation_number: 'DD-5-11-1', quotation_total: '6920000' }] }],
        ]);
        const res = await request(app).post('/api/dealer/leads/11/quotation').set('x-auth-token', D).send({
            breakdown: { base_price: 6700000, discount: 50000, insurance: 120000, registration: 150000 },
            total_cost: 1, valid_until: inDays(7),
        });
        expect(res.status).toBe(201);
        const insert = calls.find(([s]) => /INSERT INTO quotations/.test(s));
        expect(insert[1][3]).toBe('DD-5-11-1');
        expect(insert[1][4]).toBe(6920000);
    });

    test('closed or withdrawn enquiries cannot be answered', async () => {
        mockDb([
            [/FROM dealers WHERE owner_user_id/, { rows: [DEALER()] }],
            [/WHERE e\.id = \$1 AND e\.dealer_id = \$2/, { rows: [{ ...lead, status: 'cancelled' }] }],
        ]);
        const res = await request(app).post('/api/dealer/leads/11/respond').set('x-auth-token', D).send({ message: 'Hello there' });
        expect(res.status).toBe(409);
        expect(res.body.error).toMatch(/withdrawn/);
    });
});

describe('notifications', () => {
    test('marking a notification read is limited to its owner', async () => {
        mockDb([]);
        const res = await request(app).post('/api/notifications/4/read').set('x-auth-token', token('buyer', 7));
        expect(res.status).toBe(404);
        expect(calls[0][0]).toMatch(/user_id = \$2/);
        expect(calls[0][1]).toEqual([4, 7]);
    });
});
