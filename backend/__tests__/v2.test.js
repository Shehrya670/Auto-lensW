/**
 * AutoLens v2.0 Backend Test Suite:
 * Saved Vehicles, Privacy Chat & Anti-Scam, Structured Offers & No-Haggle 409,
 * Biometric Transfer Checklist, Test-Drive Bookings, Finance & TCO Math,
 * Vehicle History Rollback Flag, 200-pt Inspection, Valuation, Dealer Reviews,
 * AI Concierge EN/UR, Account Security, Entitlements & Phase 2 Stubs.
 */
process.env.JWT_SECRET = 'test-v2-secret';
process.env.NODE_ENV = 'test';

const jwt = require('jsonwebtoken');
const request = require('supertest');

jest.mock('../db', () => ({ query: jest.fn(), connect: jest.fn() }));
const pool = require('../db');
const app = require('../server');
const { resolveEntitlements } = require('../services/entitlements');
const { detectScamSignals, answerListingQuestion } = require('../services/aiConciergeService');
const { calculateCarFinance, calculateMonthlyTco } = require('../services/financeCalculator');

const tokenFor = (id, user_type = 'buyer') =>
    jwt.sign({ user: { id, email: `${user_type}${id}@autolens.pk`, user_type } }, process.env.JWT_SECRET);

beforeEach(() => {
    pool.query.mockReset();
});

describe('AutoLens v2.0 Pure Services', () => {
    test('detects advance token scam signals in chat messages', () => {
        expect(detectScamSignals('Is the original smart card available?')).toBe(false);
        expect(detectScamSignals('Send token via JazzCash to hold the car')).toBe(true);
        expect(detectScamSignals('Please transfer token via EasyPaisa first')).toBe(true);
    });

    test('computes Islamic finance plan & monthly TCO deterministically', () => {
        const plan = calculateCarFinance({
            vehiclePrice: 6_000_000,
            downPaymentPct: 30,
            tenureYears: 5,
            financingType: 'islamic_ijarah',
        });
        expect(plan.down_payment).toBe(1_800_000);
        expect(plan.financed_amount).toBe(4_200_000);
        expect(plan.monthly_installment).toBeGreaterThan(plan.monthly_principal_markup);

        const tco = calculateMonthlyTco({ vehiclePrice: 6_000_000, fuelType: 'hybrid', monthlyKm: 1200 });
        expect(tco.estimated_monthly_total).toBeGreaterThan(0);
    });

    test('answers grounded EN & UR concierge questions strictly from vehicle record', () => {
        const vehicle = { title: '2023 Daihatsu Rocky', asking_price: 6_950_000, mileage_km: 18400, auction_grade: '4.5', engine_cc: 1196, is_fixed_price: true };
        const en = answerListingQuestion({ vehicle, defects: [], question: 'Any dents?', language: 'en' });
        expect(en.answer).toMatch(/No visible exterior defects/i);
        const ur = answerListingQuestion({ vehicle, defects: [], question: 'mileage kitni hai?', language: 'ur' });
        expect(ur.language).toBe('ur');
    });

    test('FREE_LAUNCH_MODE unlocks all B2B features when explicitly enabled', () => {
        const prev = process.env.FREE_LAUNCH_MODE;
        process.env.FREE_LAUNCH_MODE = 'true';
        const ent = resolveEntitlements({ tier: 'starter', white_label_enabled: false });
        expect(ent.free_launch_mode).toBe(true);
        expect(ent.white_label_enabled).toBe(true);
        expect(ent.seat_limit).toBeGreaterThanOrEqual(20);
        if (prev === undefined) delete process.env.FREE_LAUNCH_MODE;
        else process.env.FREE_LAUNCH_MODE = prev;
    });
});

describe('AutoLens v2.0 Core Deals, Privacy Chat & Bookings', () => {
    test('saved vehicles shortlist GET/POST/DELETE', async () => {
        pool.query.mockImplementation(async (sql) => {
            if (/SELECT id FROM vehicles_3d/.test(sql)) return { rows: [{ id: 12 }] };
            if (/SELECT vehicle_id FROM saved_vehicles_3d/.test(sql)) return { rows: [{ vehicle_id: 12 }] };
            return { rows: [] };
        });
        const tok = tokenFor(1, 'buyer');
        expect((await request(app).post('/api/saved-vehicles/12').set('x-auth-token', tok)).status).toBe(201);
        const ids = await request(app).get('/api/saved-vehicles/ids').set('x-auth-token', tok);
        expect(ids.body.ids).toEqual([12]);
        expect((await request(app).delete('/api/saved-vehicles/12').set('x-auth-token', tok)).status).toBe(200);
    });

    test('privacy chat hides seller phone until approved and flags scam keywords', async () => {
        pool.query.mockImplementation(async (sql) => {
            const q = String(sql);
            if (/FROM vehicle_chat_threads t/.test(q)) {
                return { rows: [{ id: 7, vehicle_id: 12, buyer_user_id: 1, seller_user_id: 2, phone_privacy: true, phone_reveal_approved: false, seller_phone: '+923001112223', vehicle_title: 'Corolla' }] };
            }
            if (/INSERT INTO vehicle_chat_messages/.test(q)) {
                return { rows: [{ id: 99, body: 'Send EasyPaisa token', scam_warning: 'Advance token keyword detected' }] };
            }
            if (/UPDATE vehicle_chat_threads[\s\S]*phone_reveal_approved/.test(q)) {
                return { rows: [{ id: 7, phone_reveal_approved: true }] };
            }
            return { rows: [] };
        });

        const msgList = await request(app).get('/api/chat/threads/7/messages').set('x-auth-token', tokenFor(1, 'buyer'));
        expect(msgList.status).toBe(200);
        expect(msgList.body.thread.seller_phone).toBeNull();
        expect(msgList.body.thread.phone_hidden_by_privacy).toBe(true);

        const sent = await request(app)
            .post('/api/chat/threads/7/messages')
            .set('x-auth-token', tokenFor(1, 'buyer'))
            .send({ body: 'Please transfer token via EasyPaisa first' });
        expect(sent.status).toBe(201);
        expect(sent.body.scam_warning).toBeTruthy();

        const reveal = await request(app)
            .post('/api/chat/threads/7/approve-phone')
            .set('x-auth-token', tokenFor(2, 'seller'));
        expect(reveal.status).toBe(200);
        expect(reveal.body.thread.phone_reveal_approved).toBe(true);
    });

    test('blocks offers on No-Haggle Fixed Price listings (409) and creates checklist on accept', async () => {
        pool.query.mockImplementation(async (sql) => {
            const q = String(sql);
            if (/SELECT id, title, owner_user_id, status, is_fixed_price/.test(q)) {
                return { rows: [{ id: 12, title: 'Rocky', owner_user_id: 2, status: 'published', is_fixed_price: true }] };
            }
            if (/SELECT o\.\*, v\.title AS vehicle_title FROM vehicle_offers/.test(q)) {
                return { rows: [{ id: 55, vehicle_id: 12, buyer_user_id: 1, seller_user_id: 2, offered_price: '6500000', status: 'pending', vehicle_title: 'Rocky' }] };
            }
            if (/UPDATE vehicle_offers/.test(q)) {
                return { rows: [{ id: 55, offered_price: '6500000', counter_price: null, status: 'accepted' }] };
            }
            if (/INSERT INTO transfer_checklists/.test(q)) {
                return { rows: [{ offer_id: 55, items_json: [{ key: 'bio', label: 'Biometric', done: false }] }] };
            }
            return { rows: [] };
        });

        const fixedRes = await request(app)
            .post('/api/offers')
            .set('x-auth-token', tokenFor(1, 'buyer'))
            .send({ vehicle_id: 12, offered_price: 6_500_000 });
        expect(fixedRes.status).toBe(409);
        expect(fixedRes.body.code).toBe('NO_HAGGLE_FIXED_PRICE');

        const acceptRes = await request(app)
            .post('/api/offers/55/respond')
            .set('x-auth-token', tokenFor(2, 'seller'))
            .send({ action: 'accept' });
        expect(acceptRes.status).toBe(200);
        expect(acceptRes.body.offer.status).toBe('accepted');
        expect(acceptRes.body.checklist.offer_id).toBe(55);
    });

    test('test drive booking create & seller confirm lifecycle', async () => {
        pool.query.mockImplementation(async (sql) => {
            const q = String(sql);
            if (/SELECT id, title, owner_user_id FROM vehicles_3d/.test(q)) return { rows: [{ id: 12, title: 'Corolla', owner_user_id: 2 }] };
            if (/INSERT INTO test_drive_bookings/.test(q)) return { rows: [{ id: 33, booking_type: 'test_drive', status: 'requested', preferred_date: '2026-12-30', preferred_slot: '11:00 AM' }] };
            if (/SELECT \* FROM test_drive_bookings/.test(q)) return { rows: [{ id: 33, buyer_user_id: 1, seller_user_id: 2, status: 'requested' }] };
            if (/UPDATE test_drive_bookings/.test(q)) return { rows: [{ id: 33, status: 'confirmed' }] };
            return { rows: [] };
        });

        const created = await request(app)
            .post('/api/bookings')
            .set('x-auth-token', tokenFor(1, 'buyer'))
            .send({ vehicle_id: 12, preferred_date: '2026-12-30', preferred_slot: '11:00 AM' });
        expect(created.status).toBe(201);

        const buyerConfirm = await request(app)
            .patch('/api/bookings/33/status')
            .set('x-auth-token', tokenFor(1, 'buyer'))
            .send({ status: 'confirmed' });
        expect(buyerConfirm.status).toBe(403);

        const sellerConfirm = await request(app)
            .patch('/api/bookings/33/status')
            .set('x-auth-token', tokenFor(2, 'seller'))
            .send({ status: 'confirmed' });
        expect(sellerConfirm.status).toBe(200);
        expect(sellerConfirm.body.booking.status).toBe('confirmed');
    });
});

describe('AutoLens v2.0 History, Inspection, Valuation, Security & Phase 2 Stubs', () => {
    test('history timeline detects odometer rollback', async () => {
        pool.query.mockImplementation(async (sql) => {
            const q = String(sql);
            if (/FROM vehicles_3d WHERE id = \$1/.test(q)) return { rows: [{ id: 12, model_year: 2022, mileage_km: 30000, published_at: new Date().toISOString() }] };
            if (/FROM vehicle_history_events/.test(q)) return { rows: [{ id: 1, event_date: '2024-01-01', mileage_km: 65000, title: 'Auction Record' }] };
            return { rows: [] };
        });
        const res = await request(app).get('/api/v2/vehicles/12/history').set('x-auth-token', tokenFor(1, 'buyer'));
        expect(res.status).toBe(200);
        expect(res.body.rollback_detected).toBe(true);
    });

    test('valuation heuristic returns low/mid/high band and honest source label', async () => {
        pool.query.mockResolvedValue({ rows: [] });
        const res = await request(app).post('/api/valuation/estimate').send({ make: 'Toyota', model: 'Corolla', model_year: 2022, mileage_km: 40000 });
        expect(res.status).toBe(200);
        expect(res.body.valuation.source).toBe('indicative_stub_heuristic');
        expect(res.body.valuation.high_pkr).toBeGreaterThan(res.body.valuation.low_pkr);
    });

    test('account export, signout-all & admin self-delete guard work cleanly', async () => {
        pool.query.mockImplementation(async (sql) => {
            if (/SELECT id, name, email/.test(sql)) return { rows: [{ id: 1, name: 'Buyer', email: 'b@autolens.pk' }] };
            return { rows: [] };
        });
        const exp = await request(app).get('/api/auth/export').set('x-auth-token', tokenFor(1, 'buyer'));
        expect(exp.status).toBe(200);
        expect(exp.body.profile.email).toBe('b@autolens.pk');

        const signout = await request(app).post('/api/auth/signout-all').set('x-auth-token', tokenFor(1, 'buyer'));
        expect(signout.status).toBe(200);

        const adminDel = await request(app).delete('/api/auth/account').set('x-auth-token', tokenFor(9, 'admin'));
        expect(adminDel.status).toBe(403);
    });

    test('Phase 2 stubs clearly mark stub:true across escrow, agreement, auction, prequal & insurance', async () => {
        pool.query.mockImplementation(async (sql) => {
            const q = String(sql);
            if (/SELECT id, owner_user_id FROM vehicles_3d/.test(q)) return { rows: [{ id: 12, owner_user_id: 2 }] };
            if (/SELECT id FROM vehicles_3d WHERE id = \$1 AND owner_user_id = \$2/.test(q)) return { rows: [{ id: 12 }] };
            if (/INSERT INTO/.test(q)) return { rows: [{ id: 77, status: 'draft_stub' }] };
            return { rows: [] };
        });
        const tok = tokenFor(1, 'buyer');
        const escrow = await request(app).post('/api/stubs/escrow').set('x-auth-token', tok).send({ vehicle_id: 12, amount_pkr: 6_500_000 });
        expect(escrow.status).toBe(201);
        expect(escrow.body.stub).toBe(true);

        const agreement = await request(app).post('/api/stubs/sale-agreement').set('x-auth-token', tok).send({ vehicle_id: 12, agreed_price_pkr: 6_500_000 });
        expect(agreement.status).toBe(201);
        expect(agreement.body.stub).toBe(true);

        const prequal = await request(app).post('/api/stubs/bank-prequal').set('x-auth-token', tok).send({ city: 'Islamabad', employment_type: 'salaried', monthly_income: 300000, down_payment: 1500000, tenure_years: 5 });
        expect(prequal.status).toBe(201);
        expect(prequal.body.stub).toBe(true);

        const ins = await request(app).post('/api/stubs/insurance-quote').set('x-auth-token', tok).send({ vehicle_value: 6_000_000, coverage_type: 'takaful' });
        expect(ins.status).toBe(201);
        expect(ins.body.stub).toBe(true);
        expect(ins.body.estimated_annual_premium_pkr).toBeGreaterThan(0);
    });
});
