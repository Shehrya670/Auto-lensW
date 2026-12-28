/**
 * AutoLens Phase 7 Tests — B2B Dealer Virtual Storefront (/api/dealers/:slug),
 * Multi-User Team Seat Quotas, White-Label Subscription Downgrade Fallback & 3D Telemetry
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
const { resolveDealerEntitlements } = require('../routes/storefront');

const dealerToken = jwt.sign({ user: { id: 70, email: 'dealer@autolens.pk', user_type: 'dealer' } }, process.env.JWT_SECRET);

describe('Phase 7 — Subscription Entitlement & White-Label Downgrade Fallback', () => {
    test('enables white-label on active Pro/Enterprise and cleanly reverts on expired subscription', () => {
        const activePro = resolveDealerEntitlements({
            tier: 'pro',
            seat_limit: 5,
            white_label_enabled: true,
            expires_at: new Date(Date.now() + 86400_000).toISOString(),
        });
        expect(activePro.white_label_enabled).toBe(true);
        expect(activePro.seat_limit).toBe(5);

        const expiredPro = resolveDealerEntitlements({
            tier: 'pro',
            seat_limit: 5,
            white_label_enabled: true,
            expires_at: new Date(Date.now() - 86400_000).toISOString(),
        });
        expect(expiredPro.is_expired).toBe(true);
        expect(expiredPro.white_label_enabled).toBe(false);
        expect(expiredPro.tier).toBe('starter');
    });
});

describe('Phase 7 — Public Dealership Storefront, Team Seats & 3D Telemetry', () => {
    let subRow;
    let activeSeatCount;

    beforeEach(() => {
        jest.clearAllMocks();
        subRow = { tier: 'starter', seat_limit: 2, monthly_scan_quota: 15, white_label_enabled: false, expires_at: null };
        activeSeatCount = 2;

        pool.query.mockImplementation(async (sql, params = []) => {
            const q = String(sql);

            // Public storefront lookup
            if (q.includes('FROM dealers d') && q.includes('WHERE d.slug = $1')) {
                if (params[0] === 'pending-motors') {
                    return { rows: [{ id: 10, slug: 'pending-motors', verification_status: 'pending' }] };
                }
                if (params[0] === 'capital-motors') {
                    return {
                        rows: [{
                            id: 11,
                            business_name: 'Capital Motors Islamabad',
                            slug: 'capital-motors',
                            city: 'Islamabad',
                            address: 'Plot 8, G-8 Markaz',
                            phone: '+923001234567',
                            dealership_type: 'independent',
                            verification_status: 'verified',
                            is_demo: false,
                            logo_url: 'https://cdn.autolens.pk/logo.png',
                            banner_url: 'https://cdn.autolens.pk/banner.png',
                            studio_theme: 'midnight_studio',
                            sub_tier: subRow.tier,
                            seat_limit: subRow.seat_limit,
                            monthly_scan_quota: subRow.monthly_scan_quota,
                            white_label_enabled: subRow.white_label_enabled,
                            sub_expires_at: subRow.expires_at,
                        }],
                    };
                }
                return { rows: [] };
            }

            // loadDealer middleware
            if (q.includes('FROM dealers WHERE owner_user_id = $1')) {
                return { rows: [{ id: 11, owner_user_id: 70, business_name: 'Capital Motors', slug: 'capital-motors', verification_status: 'verified', is_demo: false }] };
            }

            if (q.includes('FROM dealer_subscriptions WHERE dealer_id = $1')) {
                return { rows: [subRow] };
            }

            if (q.includes('COUNT(*)::int AS n FROM dealer_members')) {
                return { rows: [{ n: activeSeatCount }] };
            }

            if (q.includes('INSERT INTO dealer_members')) {
                return { rows: [{ id: 5, full_name: params[1], email: params[2], role: params[3], is_active: true }] };
            }

            if (q.includes('FROM vehicles_3d v') && q.includes('v.dealer_id = $1')) {
                return {
                    rows: [{
                        id: 1,
                        slug: 'toyota-corolla-2025',
                        title: 'Toyota Corolla Altis 2025',
                        make: 'Toyota',
                        model: 'Corolla',
                        model_year: 2025,
                        city: 'Islamabad',
                        asking_price: '7150000',
                        mileage_km: 8500,
                        verification_status: 'verified',
                    }],
                };
            }

            // Telemetry queries
            if (q.includes('GROUP BY e.source')) {
                return { rows: [{ source: 'whatsapp', views: 120 }, { source: 'marketplace', views: 80 }] };
            }
            if (q.includes('avg_dwell_sec')) {
                return { rows: [{ total_views: 200, interior_toggles: 90, voiceover_plays: 60, whatsapp_clicks: 24, call_clicks: 8, avg_dwell_sec: 74 }] };
            }
            if (q.includes('GROUP BY h.id')) {
                return { rows: [{ id: 3, title: 'Sunroof', hotspot_type: 'feature', clicks: 45 }] };
            }

            return { rows: [] };
        });
    });

    test('requires auth (401), returns 404 for unverified dealership microsite and strips white-label when Starter/expired', async () => {
        expect((await request(app).get('/api/dealers/capital-motors')).status).toBe(401);

        const pendingRes = await request(app).get('/api/dealers/pending-motors').set('Authorization', `Bearer ${dealerToken}`);
        expect(pendingRes.status).toBe(404);

        const starterRes = await request(app).get('/api/dealers/capital-motors').set('Authorization', `Bearer ${dealerToken}`);
        expect(starterRes.status).toBe(200);
        expect(starterRes.body.dealer.branding.white_label_active).toBe(false);
        expect(starterRes.body.dealer.branding.logo_url).toBeNull();
        expect(starterRes.body.inventory).toHaveLength(1);

        // Upgrade to Pro -> white-label activates
        subRow = { tier: 'pro', seat_limit: 5, monthly_scan_quota: 60, white_label_enabled: true, expires_at: null };
        const proRes = await request(app).get('/api/dealers/capital-motors').set('Authorization', `Bearer ${dealerToken}`);
        expect(proRes.status).toBe(200);
        expect(proRes.body.dealer.branding.white_label_active).toBe(true);
        expect(proRes.body.dealer.branding.logo_url).toBe('https://cdn.autolens.pk/logo.png');
    });

    test('enforces team seat quota (409) and white-label tier gate (403)', async () => {
        const seatFull = await request(app)
            .post('/api/dealer/team')
            .set('Authorization', `Bearer ${dealerToken}`)
            .send({ full_name: 'Bilal Sales', email: 'bilal@capitalmotors.pk', role: 'sales_agent' });
        expect(seatFull.status).toBe(409);
        expect(seatFull.body.code).toBe('SEAT_LIMIT_REACHED');

        const upgradeReq = await request(app)
            .put('/api/dealer/branding')
            .set('Authorization', `Bearer ${dealerToken}`)
            .send({ logo_url: 'https://cdn.autolens.pk/custom.png' });
        expect(upgradeReq.status).toBe(403);
        expect(upgradeReq.body.code).toBe('WHITE_LABEL_UPGRADE_REQUIRED');
    });

    test('aggregates 3D showroom telemetry by source, dwell time, interior toggle & WhatsApp conversion', async () => {
        const res = await request(app)
            .get('/api/dealer/telemetry?range=30d')
            .set('Authorization', `Bearer ${dealerToken}`);

        expect(res.status).toBe(200);
        expect(res.body.summary).toMatchObject({
            total_views: 200,
            avg_dwell_sec: 74,
            interior_toggle_rate_pct: 45,
            voiceover_play_rate_pct: 30,
            whatsapp_clicks: 24,
            whatsapp_conversion_pct: 12,
        });
        expect(res.body.views_by_source[0]).toEqual({ source: 'whatsapp', views: 120 });
        expect(res.body.top_hotspots[0].title).toBe('Sunroof');
    });
});
