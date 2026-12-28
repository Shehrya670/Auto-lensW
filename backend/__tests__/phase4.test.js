/**
 * Phase 4 Tests — Fraud Heuristics, Phone/WhatsApp OTP, Passwordless Magic Login,
 * Seller KYC (CNIC Masked), Stolen Check Slot, Safe Meeting Spots, Seller Trust Card,
 * Bulk CSV Export & Social Syndication Pack.
 */
process.env.JWT_SECRET = 'test-p4-secret';
process.env.NODE_ENV = 'test';

const jwt = require('jsonwebtoken');
const request = require('supertest');

jest.mock('../db', () => ({ query: jest.fn(), connect: jest.fn() }));
const pool = require('../db');
const app = require('../server');
const { evaluateListingFraudHeuristics } = require('../routes/v2TrustAuthB2B');

const tok = (id, user_type = 'buyer') =>
    jwt.sign({ user: { id, email: `${user_type}${id}@autolens.pk`, user_type } }, process.env.JWT_SECRET);

beforeEach(() => pool.query.mockReset());

describe('Phase 4 — Auth OTP, Magic Login, KYC, Trust, Fraud & Dealer Tools', () => {
    test('evaluateListingFraudHeuristics flags bait price (<55%), duplicate frames & chassis', () => {
        const flags = evaluateListingFraudHeuristics({
            askingPrice: 2_500_000,
            medianCompPrice: 6_000_000,
            duplicateFrameCount: 2,
            duplicateChassis: true,
        });
        expect(flags.map((f) => f.code)).toEqual(
            expect.arrayContaining(['BAIT_PRICE_ANOMALY', 'DUPLICATE_PHOTOS_DETECTED', 'DUPLICATE_CHASSIS_ACTIVE'])
        );
    });

    test('OTP request returns stub dev_code and verifies phone', async () => {
        pool.query.mockImplementation(async (sql) => {
            if (/SELECT id FROM auth_otps/.test(sql)) return { rows: [{ id: 10 }] };
            return { rows: [] };
        });
        const reqOtp = await request(app).post('/api/auth/otp/request').set('x-auth-token', tok(1, 'buyer')).send({ phone: '+923001234567' });
        expect(reqOtp.status).toBe(200);
        expect(reqOtp.body.dev_code).toMatch(/^\d{6}$/);

        const verOtp = await request(app).post('/api/auth/otp/verify').set('x-auth-token', tok(1, 'buyer')).send({ phone: '+923001234567', code: reqOtp.body.dev_code });
        expect(verOtp.status).toBe(200);
        expect(verOtp.body.phone_verified).toBe(true);
    });

    test('KYC submission stores masked CNIC and never echoes raw CNIC', async () => {
        pool.query.mockImplementation(async (sql, params) => {
            if (/INSERT INTO seller_kyc_submissions/.test(sql)) {
                return { rows: [{ id: 1, cnic_masked: params[2], full_name_on_cnic: params[3], status: 'pending' }] };
            }
            return { rows: [] };
        });
        const res = await request(app)
            .post('/api/auth/kyc/submit')
            .set('x-auth-token', tok(1, 'seller'))
            .send({ cnic: '61101-1234567-9', full_name_on_cnic: 'Ali Raza' });
        expect(res.status).toBe(201);
        expect(res.body.submission.cnic_masked).toBe('61101-*****-9');
        expect(JSON.stringify(res.body)).not.toContain('1234567');
    });

    test('stolen-check stub flags TEST...STOLEN and passes normal chassis', async () => {
        pool.query.mockImplementation(async (_sql, params) => ({
            rows: [{ id: 1, chassis_or_reg: params[1], registry_source: 'cplc_safe_cities_stub', status: params[2], notes: params[3] }],
        }));
        const clear = await request(app).post('/api/verify/stolen-check').send({ chassis_or_reg: 'NZE161-12345' });
        expect(clear.body.check.status).toBe('clear_stub');
        const flagged = await request(app).post('/api/verify/stolen-check').send({ chassis_or_reg: 'ABC-STOLEN' });
        expect(flagged.body.check.status).toBe('flagged');
    });

    test('GET /api/safe-spots, seller trust card, dealer CSV export & syndication pack', async () => {
        pool.query.mockImplementation(async (sql) => {
            const q = String(sql);
            if (/FROM safe_meeting_spots/.test(q)) return { rows: [{ id: 1, city: 'Islamabad', name: 'Blue Area Hub' }] };
            if (/FROM users WHERE id = \$1/.test(q)) return { rows: [{ id: 2, name: 'Tariq', user_type: 'seller', city: 'Islamabad', email_verified: true, phone_verified: true, kyc_status: 'verified' }] };
            if (/COUNT\(\*\)::int AS sold_count/.test(q)) return { rows: [{ sold_count: 3 }] };
            if (/avg_reply_min/.test(q)) return { rows: [{ avg_reply_min: 10 }] };
            if (/FROM dealers WHERE owner_user_id/.test(q)) return { rows: [{ id: 7, slug: 'cap-motors', verification_status: 'verified' }] };
            if (/FROM vehicles_3d WHERE dealer_id/.test(q)) return { rows: [{ id: 1, slug: 'corolla', title: 'Corolla', make: 'Toyota', model: 'Corolla', model_year: 2024, city: 'Islamabad', asking_price: 6500000 }] };
            if (/FROM vehicles_3d v WHERE v\.id = \$1 AND v\.owner_user_id/.test(q)) return { rows: [{ id: 1, slug: 'corolla', title: 'Corolla', asking_price: 6500000, city: 'Islamabad', frame_urls: ['/img/0.jpg'] }] };
            return { rows: [] };
        });
        expect((await request(app).get('/api/safe-spots?city=Islamabad')).body.spots).toHaveLength(1);
        const trust = await request(app).get('/api/sellers/2/trust').set('x-auth-token', tok(1, 'buyer'));
        expect(trust.body.trust.badges).toContain('ID-Verified Seller');
        expect(trust.body.trust.reply_sla_label).toMatch(/15 min/i);

        const csv = await request(app).get('/api/dealer/inventory/export.csv').set('x-auth-token', tok(9, 'dealer'));
        expect(csv.status).toBe(200);
        expect(csv.headers['content-type']).toMatch(/text\/csv/);

        const pack = await request(app).get('/api/vehicles/1/syndication-pack').set('x-auth-token', tok(2, 'seller'));
        expect(pack.status).toBe(200);
        expect(pack.body.stub).toBe(true);
        expect(pack.body.pack.caption_ur).toBeTruthy();
    });
});
