/**
 * Phase 1 Tests — Bug Fixes (audit metadata, 4-arg notify), Real ISO QR PDFs,
 * Windshield QR PDF, Price Benchmark wiring, Insurance quote UI & Report Listing.
 */
process.env.JWT_SECRET = 'test-p1-secret';
process.env.NODE_ENV = 'test';

const jwt = require('jsonwebtoken');
const request = require('supertest');

jest.mock('../db', () => ({ query: jest.fn(), connect: jest.fn() }));
const pool = require('../db');
const app = require('../server');
const { generateQrDataUrl, generateWindshieldQrPdfBuffer } = require('../services/qrPdfService');

const tok = (id, user_type = 'buyer') =>
    jwt.sign({ user: { id, email: `${user_type}${id}@autolens.pk`, user_type } }, process.env.JWT_SECRET);

beforeEach(() => pool.query.mockReset());

describe('Phase 1 — Real ISO QR codes & Windshield QR PDF', () => {
    test('generateQrDataUrl produces a real PNG data URL', async () => {
        const url = await generateQrDataUrl('https://autolens.pk/car/demo-corolla-2025');
        expect(url).toMatch(/^data:image\/png;base64,/);
        expect(url.length).toBeGreaterThan(200);
    });

    test('generateWindshieldQrPdfBuffer returns valid single-page PDF 1.4', () => {
        const buf = generateWindshieldQrPdfBuffer({
            vehicle: { title: '2025 Corolla Altis', model_year: 2025, city: 'Islamabad', asking_price: 6700000, mileage_km: 12000, verification_status: 'verified' },
            showroomUrl: 'https://autolens.pk/car/demo-corolla-2025',
        });
        const str = buf.toString('utf8');
        expect(str.startsWith('%PDF-1.4')).toBe(true);
        expect(str).toContain('AUTOLENS 3D SHOWROOM');
        expect(str.trim().endsWith('%%EOF')).toBe(true);
    });

    test('GET /api/showroom/:slug/windshield-qr.pdf enforces auth and serves PDF', async () => {
        expect((await request(app).get('/api/showroom/demo-corolla-2025/windshield-qr.pdf')).status).toBe(401);
        pool.query.mockResolvedValueOnce({
            rows: [{ id: 1, slug: 'demo-corolla-2025', title: '2025 Corolla Altis', model_year: 2025, city: 'Islamabad', asking_price: '6700000', mileage_km: 12000, verification_status: 'verified' }],
        });
        const res = await request(app).get('/api/showroom/demo-corolla-2025/windshield-qr.pdf').set('x-auth-token', tok(1, 'buyer'));
        expect(res.status).toBe(200);
        expect(res.headers['content-type']).toMatch(/application\/pdf/i);
    });
});

describe('Phase 1 — Admin Audit metadata column fix & 4-arg notify()', () => {
    test('GET /api/admin/audit queries a.metadata AS meta (not nonexistent a.meta)', async () => {
        const seenSql = [];
        pool.query.mockImplementation(async (sql) => {
            seenSql.push(String(sql));
            if (/COUNT\(\*\)::int AS total/.test(sql)) return { rows: [{ total: 1 }] };
            return { rows: [{ id: 1, action: 'admin.dealer_approve', meta: { ok: true } }] };
        });
        const res = await request(app).get('/api/admin/audit').set('x-auth-token', tok(99, 'admin'));
        expect(res.status).toBe(200);
        expect(seenSql.some((s) => /a\.metadata AS meta/.test(s))).toBe(true);
        expect(seenSql.some((s) => /\ba\.meta\b/.test(s) && !/AS meta/.test(s))).toBe(false);
    });

    test('admin dealer approve writes readable notification title (4-arg notify)', async () => {
        const inserts = [];
        pool.query.mockImplementation(async (sql, params) => {
            if (/UPDATE dealers/.test(sql)) return { rows: [{ id: 5, owner_user_id: 22, business_name: 'Capital Motors', verification_status: 'verified' }] };
            if (/INSERT INTO notifications/.test(sql)) { inserts.push(params); return { rows: [] }; }
            return { rows: [] };
        });
        const res = await request(app)
            .post('/api/admin/dealers/5/moderate')
            .set('x-auth-token', tok(99, 'admin'))
            .send({ action: 'approve' });
        expect(res.status).toBe(200);
        expect(inserts[0][1]).toBe('Dealership verified');
        expect(inserts[0][3]).toBe('/dealer/profile');
    });
});

describe('Phase 1 — Showroom price_benchmark & real QR data URL', () => {
    test('GET /api/showroom/:slug includes price_benchmark and share.qr_data_url', async () => {
        pool.query.mockImplementation(async (sql) => {
            const q = String(sql);
            if (/FROM vehicles_3d v[\s\S]*WHERE v\.slug = \$1/.test(q)) {
                return { rows: [{ id: 1, slug: 'corolla-2025', owner_user_id: 2, title: 'Corolla 2025', make: 'Toyota', model: 'Corolla', model_year: 2025, body_type: 'sedan', city: 'Islamabad', asking_price: '6000000', status: 'published', verification_status: 'verified', view_count: 1 }] };
            }
            if (/SELECT id, make, model, model_year, asking_price/.test(q)) {
                return {
                    rows: [
                        { id: 2, make: 'Toyota', model: 'Corolla', model_year: 2025, asking_price: '6800000' },
                        { id: 3, make: 'Toyota', model: 'Corolla', model_year: 2025, asking_price: '7000000' },
                        { id: 4, make: 'Toyota', model: 'Corolla', model_year: 2025, asking_price: '7200000' },
                    ],
                };
            }
            return { rows: [] };
        });
        const res = await request(app).get('/api/showroom/corolla-2025').set('x-auth-token', tok(1, 'buyer'));
        expect(res.status).toBe(200);
        expect(res.body.price_benchmark.tier).toBe('great_deal');
        expect(res.body.share.qr_data_url).toMatch(/^data:image\/png;base64,/);
        expect(res.body.share.windshield_qr_pdf_url).toBe('/showroom/corolla-2025/windshield-qr.pdf');
    });
});
