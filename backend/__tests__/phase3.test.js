/**
 * Phase 3 Tests — Granular Marketplace Filters/Sorts, 48h Reservation Hold,
 * and Shareable Deal Summary PDF.
 */
process.env.JWT_SECRET = 'test-p3-secret';
process.env.NODE_ENV = 'test';

const jwt = require('jsonwebtoken');
const request = require('supertest');

jest.mock('../db', () => ({ query: jest.fn(), connect: jest.fn() }));
const pool = require('../db');
const app = require('../server');

const tok = (id, user_type = 'buyer') =>
    jwt.sign({ user: { id, email: `${user_type}${id}@autolens.pk`, user_type } }, process.env.JWT_SECRET);

beforeEach(() => pool.query.mockReset());

describe('Phase 3 — Reservations, Deal Summary PDF & Extended Filters', () => {
    test('POST /api/vehicles/:id/reserve creates 48h digital hold record', async () => {
        pool.query.mockImplementation(async (sql) => {
            if (/FROM vehicles_3d v/.test(sql)) return { rows: [{ id: 12, owner_user_id: 2, dealer_verification_status: 'verified' }] };
            if (/UPDATE vehicles_3d[\s\S]*reserved_until/.test(sql)) return { rows: [{ id: 12, slug: 'car-12', status: 'reserved', reserved_until: '2026-12-30T10:00:00Z' }] };
            return { rows: [] };
        });
        const res = await request(app).post('/api/vehicles/12/reserve').set('x-auth-token', tok(2, 'seller')).send({ hold_hours: 48 });
        expect(res.status).toBe(200);
        expect(res.body.vehicle.status).toBe('reserved');
        expect(res.body.vehicle.reserved_until).toBeTruthy();
    });

    test('GET /api/offers/:id/summary.pdf serves authenticated Deal Summary PDF', async () => {
        pool.query.mockResolvedValueOnce({
            rows: [{ id: 55, vehicle_slug: 'rocky-2023', vehicle_title: '2023 Rocky G', asking_price: '6950000', offered_price: '6700000', counter_price: null, city: 'Islamabad', status: 'accepted', checklist_items: [{ label: 'NADRA Biometric', done: true }] }],
        });
        const res = await request(app).get('/api/offers/55/summary.pdf').set('x-auth-token', tok(1, 'buyer'));
        expect(res.status).toBe(200);
        expect(res.headers['content-type']).toMatch(/application\/pdf/i);
        expect(res.body.toString('utf8').startsWith('%PDF-1.4')).toBe(true);
    });

    test('GET /api/showroom accepts Phase 3 filters & sort options cleanly', async () => {
        const seenSql = [];
        pool.query.mockImplementation(async (sql) => {
            seenSql.push(String(sql));
            if (/COUNT\(\*\)::int AS total/.test(sql)) return { rows: [{ total: 0 }] };
            return { rows: [] };
        });
        const res = await request(app)
            .get('/api/showroom')
            .query({ city: 'Islamabad', city_radius_km: 50, fuel_type: 'hybrid', transmission: 'cvt', max_monthly_installment: 120000, sort: 'biggest_drop' })
            .set('x-auth-token', tok(1, 'buyer'));
        expect(res.status).toBe(200);
        expect(seenSql.some((s) => /v\.city = ANY/.test(s))).toBe(true);
        expect(seenSql.some((s) => /v\.fuel_type =/.test(s))).toBe(true);
    });
});
