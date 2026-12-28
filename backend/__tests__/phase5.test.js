/**
 * Phase 5 Tests — Admin MLOps KPI Dashboard, Active-Learning JSON Export,
 * KYC Review, Free-Launch Toggle & Finance Presets.
 */
process.env.JWT_SECRET = 'test-p5-secret';
process.env.NODE_ENV = 'test';

const jwt = require('jsonwebtoken');
const request = require('supertest');

jest.mock('../db', () => ({ query: jest.fn(), connect: jest.fn() }));
const pool = require('../db');
const app = require('../server');

const adminTok = jwt.sign({ user: { id: 99, email: 'admin@autolens.pk', user_type: 'admin' } }, process.env.JWT_SECRET);

beforeEach(() => pool.query.mockReset());

describe('Phase 5 — Admin KPIs, ML Export, KYC Review & Runtime Flags', () => {
    test('GET /api/admin/kpis computes verified & 360° fallback ratios', async () => {
        pool.query.mockImplementation(async (sql) => {
            if (/live_3d_cars/.test(sql)) return { rows: [{ live_3d_cars: 10, verified_live_cars: 8, flagged_cars: 1, pending_kyc: 2, avg_sla_sec: 48 }] };
            if (/mode_3d_loaded/.test(sql)) return { rows: [{ mode_3d_loaded: 6, mode_3d_fallback: 4 }] };
            return { rows: [] };
        });
        const res = await request(app).get('/api/admin/kpis').set('x-auth-token', adminTok);
        expect(res.status).toBe(200);
        expect(res.body.kpis.verified_ratio_pct).toBe(80);
        expect(res.body.kpis.fallback_ratio_pct).toBe(40);
        expect(res.body.kpis.avg_sla_sec).toBe(48);
    });

    test('GET /api/admin/ml-export returns active-learning JSON of disputes & trims', async () => {
        pool.query.mockImplementation(async (sql) => {
            if (/FROM defect_disputes/.test(sql)) return { rows: [{ id: 1, label_decision: 'removed', defect_type: 'scratch' }] };
            if (/cv_predicted_variant/.test(sql)) return { rows: [{ vehicle_id: 2, make: 'Toyota', cv_predicted_variant: 'Yaris ATIV X' }] };
            return { rows: [] };
        });
        const res = await request(app).get('/api/admin/ml-export').set('x-auth-token', adminTok);
        expect(res.status).toBe(200);
        expect(res.body.schema_version).toBe('autolens-active-learning-v1');
        expect(res.body.defect_disputes).toHaveLength(1);
        expect(res.body.trim_records).toHaveLength(1);
    });

    test('POST /api/admin/kyc/:id/review approves seller KYC and notifies user', async () => {
        pool.query.mockImplementation(async (sql) => {
            if (/UPDATE seller_kyc_submissions/.test(sql)) return { rows: [{ id: 4, user_id: 15, status: 'verified', cnic_masked: '61101-*****-1' }] };
            return { rows: [] };
        });
        const res = await request(app).post('/api/admin/kyc/4/review').set('x-auth-token', adminTok).send({ decision: 'verified' });
        expect(res.status).toBe(200);
        expect(res.body.submission.status).toBe('verified');
    });

    test('PUT /api/admin/settings/free-launch toggles free launch setting cleanly', async () => {
        const prev = process.env.FREE_LAUNCH_MODE;
        pool.query.mockResolvedValue({ rows: [] });
        const res = await request(app).put('/api/admin/settings/free-launch').set('x-auth-token', adminTok).send({ enabled: true });
        expect(res.status).toBe(200);
        expect(res.body.free_launch_mode).toBe(true);
        if (prev === undefined) delete process.env.FREE_LAUNCH_MODE;
        else process.env.FREE_LAUNCH_MODE = prev;
    });
});
