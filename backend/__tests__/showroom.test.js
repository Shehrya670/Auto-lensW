process.env.JWT_SECRET = 'test-showroom-secret';

const request = require('supertest');
const jwt = require('jsonwebtoken');

jest.mock('../db', () => ({ query: jest.fn() }));
const pool = require('../db');
const app = require('../server');
const { toWhatsAppDigits } = require('../services/showroomService');

const authToken = (user_type = 'seller', id = 15) =>
    jwt.sign({ user: { id, user_type } }, 'test-showroom-secret');

const calls = [];
function mockDb(routes) {
    pool.query.mockImplementation(async (sql, params) => {
        calls.push([sql, params]);
        for (const [pattern, result] of routes) {
            if (pattern.test(sql)) {
                return typeof result === 'function' ? result(sql, params) : result;
            }
        }
        return { rows: [] };
    });
}

beforeEach(() => {
    pool.query.mockReset();
    calls.length = 0;
});

const SAMPLE_VEHICLE = (overrides = {}) => ({
    id: 42,
    slug: 'toyota-corolla-altis-2025',
    owner_user_id: 15,
    dealer_id: null,
    title: '2025 Toyota Corolla Altis 1.6 X CVT',
    make: 'Toyota',
    model: 'Corolla',
    variant_name: 'Altis 1.6 X CVT',
    model_year: 2025,
    body_type: 'sedan',
    city: 'Islamabad',
    registration_city: 'Islamabad',
    registration_status: 'registered',
    asking_price: '6700000',
    mileage_km: 12000,
    transmission: 'cvt',
    fuel_type: 'petrol',
    exterior_color: 'White',
    engine_cc: 1598,
    description: 'Clean single-owner car.',
    whatsapp_number: '0300 1234567',
    contact_phone: '+92 300 1234567',
    auction_grade: null,
    status: 'published',
    verification_status: 'verified',
    verification_summary: { live_capture: true, chassis_match: true },
    is_public_marketplace: true,
    is_demo: false,
    view_count: 10,
    whatsapp_click_count: 2,
    seller_name: 'Ali Raza',
    owner_phone: '+92 300 1234567',
    owner_whatsapp: '0300 1234567',
    dealer_record_id: null,
    dealer_is_demo: false,
    ...overrides,
});

const SAMPLE_FRAMES = [
    { id: 1, frame_index: 0, angle_deg: 0, preview_url: '/img/0.jpg', high_res_url: '/img/0-hd.jpg', masked_url: '/img/0-masked.jpg', studio_url: null },
    { id: 2, frame_index: 1, angle_deg: 30, preview_url: '/img/30.jpg', high_res_url: '/img/30-hd.jpg', masked_url: null, studio_url: null },
];

const SAMPLE_HOTSPOTS = [
    { id: 10, hotspot_type: 'feature', view_mode: 'exterior', title: 'LED Headlamps', description: 'Factory LEDs', category: 'lighting', frame_index: 0, x_pct: '72.00', y_pct: '55.00', closeup_url: null, is_editable: true, sort_order: 0 },
    { id: 11, hotspot_type: 'proof_shot', view_mode: 'exterior', title: 'Ignition-ON Odometer', description: 'No warning lights', category: 'odometer', frame_index: 1, x_pct: '48.00', y_pct: '40.00', closeup_url: '/img/odo.jpg', is_editable: false, sort_order: 1 },
];

describe('WhatsApp number formatting', () => {
    test('normalises Pakistani 03xx and +92 numbers cleanly', () => {
        expect(toWhatsAppDigits('0300 1234567')).toBe('923001234567');
        expect(toWhatsAppDigits('+92-321-7654321')).toBe('923217654321');
        expect(toWhatsAppDigits('invalid')).toBeNull();
    });
});

describe('Gated Zero-App 3D Showroom (/api/showroom)', () => {
    test('GET /api/showroom/:slug requires auth (401) and returns full payload with JWT', async () => {
        expect((await request(app).get('/api/showroom/toyota-corolla-altis-2025')).status).toBe(401);

        mockDb([
            [/FROM vehicles_3d v[\s\S]*WHERE v\.slug = \$1/, { rows: [SAMPLE_VEHICLE()] }],
            [/FROM vehicle_spin_frames/, { rows: SAMPLE_FRAMES }],
            [/FROM vehicle_interior_panoramas/, { rows: [{ id: 5, panorama_url: '/img/pano.jpg', preview_url: '/img/pano.jpg', default_yaw: 0, default_pitch: 0 }] }],
            [/FROM vehicle_hotspots/, { rows: SAMPLE_HOTSPOTS }],
            [/WHERE v\.id <> \$1/, { rows: [] }],
        ]);

        const res = await request(app)
            .get('/api/showroom/toyota-corolla-altis-2025')
            .set('x-auth-token', authToken('buyer', 99));
        expect(res.status).toBe(200);
        expect(res.body.vehicle.asking_price).toBe(6700000);
        expect(res.body.availability.is_available).toBe(true);
        expect(res.body.media.frame_count).toBe(2);
        expect(res.body.media.frames[0].display_url).toBe('/img/0-masked.jpg');
        expect(res.body.media.frames[0].has_plate_mask).toBe(true);
        expect(res.body.media.interior.panorama_url).toBe('/img/pano.jpg');
        expect(res.body.hotspots.features).toHaveLength(1);
        expect(res.body.hotspots.proof_shots).toHaveLength(1);
        expect(res.body.contact.can_whatsapp).toBe(true);
        expect(res.body.contact.whatsapp_url).toMatch(/^https:\/\/wa\.me\/923001234567\?text=/);
        expect(res.body.share.showroom_url).toMatch(/\/car\/toyota-corolla-altis-2025$/);
        expect(res.body.share.embed_iframe).toContain('/embed/car/toyota-corolla-altis-2025');
    });

    test('hides contact details on DEMO showrooms and handles Sold/Reserved without 404 (FR-3D-06)', async () => {
        mockDb([
            [/FROM vehicles_3d v[\s\S]*WHERE v\.slug = \$1/, { rows: [SAMPLE_VEHICLE({ status: 'sold', is_demo: true })] }],
            [/WHERE v\.id <> \$1/, { rows: [{ id: 99, slug: 'similar-car', title: 'Similar 3D Car', asking_price: '6500000', city: 'Islamabad' }] }],
            [/FROM vehicle_spin_frames/, { rows: SAMPLE_FRAMES }],
            [/FROM vehicle_hotspots/, { rows: [] }],
        ]);

        const res = await request(app)
            .get('/api/showroom/toyota-corolla-altis-2025')
            .set('x-auth-token', authToken('buyer', 99));
        expect(res.status).toBe(200);
        expect(res.body.availability.is_available).toBe(false);
        expect(res.body.availability.banner_title).toMatch(/sold/i);
        expect(res.body.contact.can_whatsapp).toBe(false);
        expect(res.body.contact.phone).toBeNull();
        expect(res.body.contact.demo_contact_hidden).toBe(true);
        expect(res.body.similar).toHaveLength(1);
    });

    test('GET /api/showroom/:slug/og returns escaped Open Graph HTML for WhatsApp previews', async () => {
        mockDb([
            [/FROM vehicles_3d v[\s\S]*WHERE v\.slug = \$1/, { rows: [SAMPLE_VEHICLE({ title: 'Corolla <Altis> & "X"' })] }],
            [/FROM vehicle_spin_frames/, { rows: SAMPLE_FRAMES }],
        ]);

        const res = await request(app).get('/api/showroom/toyota-corolla-altis-2025/og');
        expect(res.status).toBe(200);
        expect(res.headers['content-type']).toMatch(/text\/html/);
        expect(res.text).toContain('property="og:title"');
        expect(res.text).toContain('Corolla &lt;Altis&gt; &amp; &quot;X&quot;');
        expect(res.text).not.toContain('<Altis>');
    });

    test('POST /api/showroom/:slug/telemetry logs events, increments whatsapp_click_count, and validates payloads', async () => {
        mockDb([[/FROM vehicles_3d v[\s\S]*WHERE v\.slug = \$1/, { rows: [SAMPLE_VEHICLE()] }]]);

        const bad = await request(app)
            .post('/api/showroom/toyota-corolla-altis-2025/telemetry')
            .set('x-auth-token', authToken('buyer', 99))
            .send({ event_type: 'bogus_event' });
        expect(bad.status).toBe(400);

        const ok = await request(app)
            .post('/api/showroom/toyota-corolla-altis-2025/telemetry')
            .set('x-auth-token', authToken('buyer', 99))
            .send({ event_type: 'whatsapp_click', source: 'whatsapp' });
        expect(ok.status).toBe(202);
        expect(calls.some(([sql]) => /INSERT INTO vehicle_telemetry_events/.test(sql))).toBe(true);
        expect(calls.some(([sql]) => /whatsapp_click_count = whatsapp_click_count \+ 1/.test(sql))).toBe(true);
    });

    test('returns 404 for unknown showroom slug and 400 for invalid slug', async () => {
        mockDb([]);
        expect((await request(app).get('/api/showroom/missing-car').set('x-auth-token', authToken('buyer', 99))).status).toBe(404);
        expect((await request(app).get('/api/showroom/Bad%20Slug!').set('x-auth-token', authToken('buyer', 99))).status).toBe(400);
    });
});

describe('Authenticated 3D Vehicle CRUD & Hotspot Protection (/api/vehicles)', () => {
    test('requires authentication', async () => {
        expect((await request(app).get('/api/vehicles/mine')).status).toBe(401);
    });

    test('creates a draft vehicle with unique slug', async () => {
        mockDb([
            [/SELECT slug FROM vehicles_3d/, { rows: [{ slug: 'toyota-yaris-ativ-x-2025' }] }],
            [/INSERT INTO vehicles_3d/, (_sql, p) => ({ rows: [{ id: 88, slug: p[0], title: p[3], asking_price: String(p[12]), status: 'draft' }] })],
        ]);
        const res = await request(app)
            .post('/api/vehicles')
            .set('x-auth-token', authToken('seller', 15))
            .send({
                title: '2025 Toyota Yaris ATIV X',
                make: 'Toyota',
                model: 'Yaris',
                variant_name: 'ATIV X',
                model_year: 2025,
                city: 'Islamabad',
                asking_price: 5500000,
            });
        expect(res.status).toBe(201);
        expect(res.body.vehicle.slug).toBe('toyota-yaris-ativ-x-2025-2');
        expect(res.body.vehicle.status).toBe('draft');
    });

    test('blocks publishing a vehicle with zero frames (409) or from an unverified dealer (403)', async () => {
        mockDb([
            [/FROM vehicles_3d v[\s\S]*WHERE v\.id = \$1 AND v\.owner_user_id = \$2/, { rows: [{ id: 10, status: 'draft', dealer_id: 3, dealer_verification_status: 'pending' }] }],
        ]);
        const pendingDealer = await request(app)
            .post('/api/vehicles/10/status')
            .set('x-auth-token', authToken('dealer', 15))
            .send({ status: 'published' });
        expect(pendingDealer.status).toBe(403);

        mockDb([
            [/FROM vehicles_3d v[\s\S]*WHERE v\.id = \$1 AND v\.owner_user_id = \$2/, { rows: [{ id: 10, status: 'draft', dealer_id: null }] }],
            [/COUNT\(\*\)::int AS n FROM vehicle_spin_frames/, { rows: [{ n: 0 }] }],
        ]);
        const noFrames = await request(app)
            .post('/api/vehicles/10/status')
            .set('x-auth-token', authToken('seller', 15))
            .send({ status: 'published' });
        expect(noFrames.status).toBe(409);
    });

    test('blocks editing or deleting tamper-evident proof_shot hotspots (403) while allowing feature edits', async () => {
        mockDb([
            [/FROM vehicles_3d v[\s\S]*WHERE v\.id = \$1 AND v\.owner_user_id = \$2/, { rows: [{ id: 42, status: 'draft', dealer_id: null }] }],
            [/SELECT id, hotspot_type, is_editable FROM vehicle_hotspots/, { rows: [{ id: 11, hotspot_type: 'proof_shot', is_editable: false }] }],
        ]);
        const delProof = await request(app)
            .delete('/api/vehicles/42/hotspots/11')
            .set('x-auth-token', authToken('seller', 15));
        expect(delProof.status).toBe(403);

        mockDb([
            [/FROM vehicles_3d v[\s\S]*WHERE v\.id = \$1 AND v\.owner_user_id = \$2/, { rows: [{ id: 42, status: 'draft', dealer_id: null }] }],
            [/SELECT id, hotspot_type, is_editable FROM vehicle_hotspots/, { rows: [{ id: 10, hotspot_type: 'feature', is_editable: true }] }],
            [/UPDATE vehicle_hotspots/, { rows: [{ id: 10, title: 'Updated LEDs', x_pct: '72.00', y_pct: '55.00' }] }],
        ]);
        const updFeature = await request(app)
            .put('/api/vehicles/42/hotspots/10')
            .set('x-auth-token', authToken('seller', 15))
            .send({ title: 'Updated LEDs' });
        expect(updFeature.status).toBe(200);
        expect(updFeature.body.hotspot.title).toBe('Updated LEDs');
    });

    test('only draft vehicles can be deleted (published returns 409)', async () => {
        mockDb([
            [/FROM vehicles_3d v[\s\S]*WHERE v\.id = \$1 AND v\.owner_user_id = \$2/, { rows: [{ id: 42, status: 'published', dealer_id: null }] }],
        ]);
        const res = await request(app)
            .delete('/api/vehicles/42')
            .set('x-auth-token', authToken('seller', 15));
        expect(res.status).toBe(409);
    });
});
