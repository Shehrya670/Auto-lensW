/**
 * Phase 2 Tests — Repair Cost Estimate, Chassis Photo Archive / pHash alerts,
 * Underbody + Engine Audio upload acceptance.
 */
process.env.JWT_SECRET = 'test-p2-secret';
process.env.NODE_ENV = 'test';

const jwt = require('jsonwebtoken');
const request = require('supertest');

jest.mock('../db', () => ({ query: jest.fn(), connect: jest.fn() }));
const pool = require('../db');
const app = require('../server');
const { estimateDefectRepairCostPkr } = require('../services/cvService');

const tok = (id, user_type = 'buyer') =>
    jwt.sign({ user: { id, email: `${user_type}${id}@autolens.pk`, user_type } }, process.env.JWT_SECRET);

beforeEach(() => pool.query.mockReset());

describe('Phase 2 — Repair cost range & archive/pHash endpoints', () => {
    test('estimateDefectRepairCostPkr returns illustrative PKR workshop band', () => {
        const dent = estimateDefectRepairCostPkr('dent', 'moderate');
        expect(dent.currency).toBe('PKR');
        expect(dent.is_estimate).toBe(true);
        expect(dent.max_pkr).toBeGreaterThan(dent.min_pkr);
    });

    test('GET /api/v2/vehicles/:id/archive returns historical snapshots & duplicate frame alerts', async () => {
        pool.query.mockImplementation(async (sql) => {
            const q = String(sql);
            if (/SELECT chassis_hash FROM jdm_auction_checks/.test(q)) return { rows: [{ chassis_hash: 'abc123' }] };
            if (/FROM frame_phashes fp1/.test(q)) return { rows: [{ matched_vehicle_id: 99, frame_index: 2, phash_hex: 'deadbeef' }] };
            if (/FROM chassis_photo_archive/.test(q)) return { rows: [{ id: 1, vehicle_id: 50, snapshot_url: '/img/old.jpg', mileage_km: 15000, captured_at: '2025-06-01' }] };
            return { rows: [] };
        });
        const res = await request(app).get('/api/v2/vehicles/12/archive').set('x-auth-token', tok(1, 'buyer'));
        expect(res.status).toBe(200);
        expect(res.body.historical_snapshots).toHaveLength(1);
        expect(res.body.duplicate_frame_alerts).toHaveLength(1);
    });
});
