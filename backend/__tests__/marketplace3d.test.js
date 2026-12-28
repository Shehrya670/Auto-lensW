/**
 * AutoLens Phase 8 Tests — Provincial On-Road Cost Estimator (ICT/Punjab/Sindh/KP, Filer vs Non-Filer,
 * missing engine_cc), Market Price Benchmark (threshold & anti-sponsorship), Saved Searches
 * (max 10 + 24h anti-spam dedup + unsubscribe) & Duplicate Report Protection
 */
process.env.JWT_SECRET = 'test-secret-key';
process.env.NODE_ENV = 'test';

const jwt = require('jsonwebtoken');
const request = require('supertest');

jest.mock('../db', () => ({
    query: jest.fn(),
    connect: jest.fn(),
}));

const pool = require('../db');
const app = require('../server');
const { estimateOnRoadCost } = require('../services/taxEstimator');
const { computePriceBenchmark } = require('../services/priceBenchmark');
const { matchSavedSearchesForVehicle } = require('../routes/marketplace3d');

const buyerToken = jwt.sign({ user: { id: 80, email: 'buyer@autolens.pk', user_type: 'buyer' } }, process.env.JWT_SECRET);

describe('Phase 8 — Provincial On-Road Cost Estimator (FR-MKT-04)', () => {
    test('calculates Filer vs Non-Filer taxes across all 4 provinces accurately', () => {
        for (const province of ['ict', 'punjab', 'sindh', 'kp']) {
            const filer = estimateOnRoadCost({ askingPrice: 5_000_000, engineCc: 1598, province, regType: 'transfer', isFiler: true });
            const nonFiler = estimateOnRoadCost({ askingPrice: 5_000_000, engineCc: 1598, province, regType: 'transfer', isFiler: false });

            expect(filer.status).toBe('estimated');
            expect(nonFiler.status).toBe('estimated');
            expect(nonFiler.estimated_on_road_total).toBeGreaterThan(filer.estimated_on_road_total);
            expect(filer.filer_savings).toBe(nonFiler.breakdown.withholding_tax - filer.breakdown.withholding_tax);
        }
    });

    test('handles missing engine_cc honestly without silently defaulting to 0 or 1000cc', () => {
        const res = estimateOnRoadCost({ askingPrice: 4_500_000, engineCc: null, province: 'punjab', isFiler: true });
        expect(res.status).toBe('missing_engine_cc');
        expect(res.estimated_on_road_total).toBeNull();
        expect(res.message).toMatch(/displacement/i);
    });
});

describe('Phase 8 — Explainable Market Price Benchmark (FR-MKT-07)', () => {
    test('returns insufficient_data below 3 comps and ignores sponsorship flags', () => {
        const subject = { id: 1, make: 'Toyota', model: 'Corolla', model_year: 2024, asking_price: 6_200_000, is_sponsored: true };

        const tooFew = computePriceBenchmark({
            subjectVehicle: subject,
            comparableVehicles: [
                { id: 2, make: 'Toyota', model: 'Corolla', model_year: 2024, asking_price: 7_000_000 },
                { id: 3, make: 'Toyota', model: 'Corolla', model_year: 2024, asking_price: 7_100_000 },
            ],
        });
        expect(tooFew.status).toBe('insufficient_data');

        const greatDeal = computePriceBenchmark({
            subjectVehicle: subject,
            comparableVehicles: [
                { id: 2, make: 'Toyota', model: 'Corolla', model_year: 2024, asking_price: 7_000_000 },
                { id: 3, make: 'Toyota', model: 'Corolla', model_year: 2024, asking_price: 7_100_000 },
                { id: 4, make: 'Toyota', model: 'Corolla', model_year: 2023, asking_price: 6_900_000 },
            ],
        });
        expect(greatDeal.status).toBe('benchmarked');
        expect(greatDeal.tier).toBe('great_deal');
        expect(greatDeal.sponsorship_ignored).toBe(true);

        const above = computePriceBenchmark({
            subjectVehicle: { ...subject, asking_price: 8_200_000 },
            comparableVehicles: [
                { id: 2, make: 'Toyota', model: 'Corolla', model_year: 2024, asking_price: 7_000_000 },
                { id: 3, make: 'Toyota', model: 'Corolla', model_year: 2024, asking_price: 7_100_000 },
                { id: 4, make: 'Toyota', model: 'Corolla', model_year: 2023, asking_price: 6_900_000 },
            ],
        });
        expect(above.tier).toBe('above_market');
    });
});

describe('Phase 8 — Saved Searches, 24h Alert Dedup & Listing Reports', () => {
    let savedCount;
    let openReports;

    beforeEach(() => {
        jest.clearAllMocks();
        savedCount = 10;
        openReports = [];

        pool.query.mockImplementation(async (sql, params = []) => {
            const q = String(sql);

            if (q.includes('COUNT(*)::int AS n FROM saved_searches')) {
                return { rows: [{ n: savedCount }] };
            }
            if (q.includes('INSERT INTO saved_searches')) {
                savedCount += 1;
                return { rows: [{ id: 1, name: params[1], filters: JSON.parse(params[2]), frequency: params[3], is_active: true, unsubscribe_token: params[5] }] };
            }
            if (q.includes('UPDATE saved_searches SET is_active = false WHERE unsubscribe_token = $1')) {
                return params[0] === 'valid_unsub_token_1234' ? { rows: [{ id: 1, name: 'Lahore Rocky' }] } : { rows: [] };
            }
            if (q.includes('SELECT id, owner_user_id FROM vehicles_3d WHERE id = $1')) {
                return { rows: [{ id: params[0], owner_user_id: 99 }] };
            }
            if (q.includes("FROM listing_reports") && q.includes("status = 'open'")) {
                const hit = openReports.find((r) => r.vehicle_id === params[0] && r.reporter_user_id === params[1]);
                return { rows: hit ? [hit] : [] };
            }
            if (q.includes('INSERT INTO listing_reports')) {
                const row = { id: openReports.length + 1, vehicle_id: params[0], reporter_user_id: params[1], reason: params[2], status: 'open' };
                openReports.push(row);
                return { rows: [row] };
            }
            return { rows: [] };
        });
    });

    test('enforces 24h anti-spam dedup and >=1% price-drop threshold in saved search matching', () => {
        const now = Date.now();
        const vehicle = { make: 'Daihatsu', city: 'Lahore', asking_price: 6_500_000, model_year: 2023, verification_status: 'verified', auction_grade: '4.5' };
        const searches = [
            { id: 1, is_active: true, filters: { make: 'Daihatsu', max_price: 7_000_000, min_grade: 4.0 }, last_notified_at: new Date(now - 3600_000).toISOString() }, // 1h ago -> suppressed
            { id: 2, is_active: true, filters: { make: 'Daihatsu', max_price: 7_000_000, min_grade: 4.0 }, last_notified_at: new Date(now - 26 * 3600_000).toISOString() }, // 26h ago -> match
        ];
        expect(matchSavedSearchesForVehicle({ vehicle, searches, priceDropPct: 0.4, nowMs: now })).toHaveLength(0);
        const matched = matchSavedSearchesForVehicle({ vehicle, searches, priceDropPct: 2.5, nowMs: now });
        expect(matched.map((s) => s.id)).toEqual([2]);
    });

    test('enforces max 10 saved searches (409) and supports one-click unsubscribe', async () => {
        const limitRes = await request(app)
            .post('/api/saved-searches')
            .set('Authorization', `Bearer ${buyerToken}`)
            .send({ name: 'Overflow Search', filters: { make: 'Toyota' } });
        expect(limitRes.status).toBe(409);
        expect(limitRes.body.code).toBe('SAVED_SEARCH_LIMIT_REACHED');

        const unsubRes = await request(app).get('/api/saved-searches/unsubscribe/valid_unsub_token_1234');
        expect(unsubRes.status).toBe(200);
        expect(unsubRes.body.message).toMatch(/Lahore Rocky/i);
    });

    test('prevents duplicate open reports from the same user for a listing (409)', async () => {
        const r1 = await request(app)
            .post('/api/vehicles/55/report')
            .set('Authorization', `Bearer ${buyerToken}`)
            .send({ reason: 'odometer_fraud', details: 'Japan sheet shows 120k km vs 40k listed.' });
        expect(r1.status).toBe(201);

        const r2 = await request(app)
            .post('/api/vehicles/55/report')
            .set('Authorization', `Bearer ${buyerToken}`)
            .send({ reason: 'odometer_fraud' });
        expect(r2.status).toBe(409);
        expect(r2.body.code).toBe('DUPLICATE_OPEN_REPORT');
    });
});
