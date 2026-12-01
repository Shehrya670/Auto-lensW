process.env.JWT_SECRET = 'test-secret';

const request = require('supertest');
const jwt = require('jsonwebtoken');

jest.mock('../db', () => ({ query: jest.fn() }));
const pool = require('../db');
const app = require('../server');

const token = (user_type, id = 7) => jwt.sign({ user: { id, user_type } }, 'test-secret');
const calls = [];
function mockDb(routes) {
    pool.query.mockImplementation(async (sql, params) => {
        calls.push([sql, params]);
        for (const [pattern, result] of routes) if (pattern.test(sql)) return typeof result === 'function' ? result(sql, params) : result;
        return { rows: [] };
    });
}
beforeEach(() => { pool.query.mockReset(); calls.length = 0; });

describe('/api/saved-cars', () => {
    test('requires a buyer account', async () => {
        expect((await request(app).get('/api/saved-cars')).status).toBe(401);
        expect((await request(app).get('/api/saved-cars').set('x-auth-token', token('dealer'))).status).toBe(403);
    });

    test('saving an unknown car is a 404; a valid one is saved idempotently', async () => {
        mockDb([[/FROM car_variants WHERE id/, { rows: [] }]]);
        expect((await request(app).post('/api/saved-cars/999').set('x-auth-token', token('buyer'))).status).toBe(404);

        mockDb([
            [/FROM car_variants WHERE id/, { rows: [{ '?column?': 1 }] }],
            [/COUNT\(\*\)::int AS n FROM saved_cars/, { rows: [{ n: 0 }] }],
        ]);
        const res = await request(app).post('/api/saved-cars/3').set('x-auth-token', token('buyer', 7));
        expect(res.status).toBe(201);
        const insert = calls.find(([sql]) => /INSERT INTO saved_cars/.test(sql));
        expect(insert[0]).toMatch(/ON CONFLICT/);
        expect(insert[1]).toEqual([7, 3]);
    });

    test('caps saved cars at 50', async () => {
        mockDb([
            [/FROM car_variants WHERE id/, { rows: [{ '?column?': 1 }] }],
            [/COUNT\(\*\)::int AS n FROM saved_cars/, { rows: [{ n: 50 }] }],
        ]);
        expect((await request(app).post('/api/saved-cars/3').set('x-auth-token', token('buyer'))).status).toBe(409);
    });

    test('rejects a non-numeric id', async () => {
        expect((await request(app).delete('/api/saved-cars/abc').set('x-auth-token', token('buyer'))).status).toBe(400);
    });

    test('delete only touches the signed-in user’s rows', async () => {
        mockDb([]);
        await request(app).delete('/api/saved-cars/3').set('x-auth-token', token('buyer', 7));
        const del = calls.find(([sql]) => /DELETE FROM saved_cars/.test(sql));
        expect(del[0]).toMatch(/user_id = \$1 AND variant_id = \$2/);
        expect(del[1]).toEqual([7, 3]);
    });
});

describe('PATCH /api/enquiries/:id/cancel', () => {
    test('cancels an open enquiry owned by the buyer and notifies the dealer', async () => {
        mockDb([
            [/UPDATE enquiries SET status = 'cancelled'/, { rows: [{ id: 4, status: 'cancelled', cancelled_at: 'now', dealer_id: 2 }] }],
            [/SELECT owner_user_id FROM dealers/, { rows: [{ owner_user_id: 30 }] }],
        ]);
        const res = await request(app).patch('/api/enquiries/4/cancel').set('x-auth-token', token('buyer', 7));
        expect(res.status).toBe(200);
        expect(res.body.enquiry).toEqual({ id: 4, status: 'cancelled', cancelled_at: 'now' });
        const upd = calls.find(([sql]) => /UPDATE enquiries/.test(sql));
        expect(upd[0]).toMatch(/buyer_id = \$2/);
        expect(calls.find(([sql]) => /INSERT INTO notifications/.test(sql))[1][0]).toBe(30);
    });

    test('409 for an enquiry that is already closed, 404 for someone else’s', async () => {
        mockDb([[/SELECT status FROM enquiries/, { rows: [{ status: 'closed_won' }] }]]);
        const closed = await request(app).patch('/api/enquiries/4/cancel').set('x-auth-token', token('buyer'));
        expect(closed.status).toBe(409);
        expect(closed.body.error).toMatch(/closed won/);

        mockDb([]);
        expect((await request(app).patch('/api/enquiries/4/cancel').set('x-auth-token', token('buyer'))).status).toBe(404);
    });
});

describe('PUT /api/auth/me buyer preferences', () => {
    test('saves city, budget and brands that exist in the catalogue', async () => {
        mockDb([
            [/SELECT slug FROM car_brands/, { rows: [{ slug: 'toyota' }, { slug: 'honda' }] }],
            [/UPDATE users SET/, { rows: [{ id: 7, city: 'Islamabad', budget_max: 5000000, preferred_brands: ['toyota', 'honda'] }] }],
        ]);
        const res = await request(app).put('/api/auth/me').set('x-auth-token', token('buyer', 7))
            .send({ city: 'Islamabad', budget_max: 5000000, preferred_brands: ['toyota', 'honda', 'toyota'] });
        expect(res.status).toBe(200);
        const upd = calls.find(([sql]) => /UPDATE users SET/.test(sql));
        expect(upd[1]).toEqual(['Islamabad', 5000000, ['toyota', 'honda'], 7]);
    });

    test('rejects unknown brands and invalid values', async () => {
        mockDb([[/SELECT slug FROM car_brands/, { rows: [{ slug: 'toyota' }] }]]);
        const unknown = await request(app).put('/api/auth/me').set('x-auth-token', token('buyer'))
            .send({ preferred_brands: ['toyota', 'ferrari'] });
        expect(unknown.status).toBe(400);
        expect(calls.some(([sql]) => /UPDATE users/.test(sql))).toBe(false);

        const bad = await request(app).put('/api/auth/me').set('x-auth-token', token('buyer'))
            .send({ budget_max: -5, city: '<script>' });
        expect(bad.status).toBe(400);
    });
});

describe('GET /api/catalog/summaries', () => {
    test('validates the slug list', async () => {
        expect((await request(app).get('/api/catalog/summaries')).status).toBe(400);
        expect((await request(app).get('/api/catalog/summaries').query({ slugs: 'ok-slug,Bad Slug!' })).status).toBe(400);
        const many = Array.from({ length: 13 }, (_, i) => `car-${i}`).join(',');
        expect((await request(app).get('/api/catalog/summaries').query({ slugs: many })).status).toBe(400);
    });
});
