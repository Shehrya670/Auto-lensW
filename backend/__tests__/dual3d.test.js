/**
 * AutoLens Phase 10A/10B Tests — Dual-Engine 3D Gaussian Splatting Webhook,
 * HMAC Verification, Storage Key Helpers & Showroom model_3d Payload
 */
process.env.JWT_SECRET = 'test-dual3d-secret';
process.env.AI_WORKER_WEBHOOK_SECRET = 'test-webhook-hmac-secret';
process.env.NODE_ENV = 'test';

const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const request = require('supertest');
const viewerToken = jwt.sign({ user: { id: 7, user_type: 'buyer' } }, process.env.JWT_SECRET);

jest.mock('../db', () => ({ query: jest.fn() }));
const pool = require('../db');
const app = require('../server');
const {
    buildPublicSpinKey,
    buildPublic3DKey,
    buildPrivateVaultKey,
    createPresignedReadUrl,
} = require('../services/storageService');

function signPayload(body) {
    const raw = JSON.stringify(body);
    const sig = crypto
        .createHmac('sha256', process.env.AI_WORKER_WEBHOOK_SECRET)
        .update(Buffer.from(raw, 'utf8'))
        .digest('hex');
    return { raw, sig };
}

beforeEach(() => {
    pool.query.mockReset();
});

describe('Phase 10A — Neon S3 storageService helpers', () => {
    test('generates deterministic, sanitized public & private vault keys', () => {
        expect(buildPublicSpinKey(42, '../angle 00.webp')).toBe('public/vehicles/42/spin/_angle_00.webp');
        expect(buildPublic3DKey(42, 'model.spz')).toBe('public/vehicles/42/3d/model.spz');
        expect(buildPrivateVaultKey(42, 'excise', 'card front.jpg')).toBe('private/vault/42/excise/card_front.jpg');
    });

    test('caps presigned vault read URL TTL at 600s and degrades cleanly in test env', async () => {
        const res = await createPresignedReadUrl({ key: 'private/vault/42/excise/card.jpg', expiresInSec: 9999 });
        expect(res.enabled).toBe(false);
        expect(res.expires_in_sec).toBe(600);
        expect(res.provider).toBe('local_fallback');
    });
});

describe('Phase 10B — HMAC-signed AI Worker callback (/api/internal/ai-worker/callback)', () => {
    test('rejects missing or invalid HMAC signatures with 401', async () => {
        const payload = { vehicle_id: 42, status: 'ready', splat_url: 'https://cdn.autolens.pk/42/model.spz' };

        const noSig = await request(app).post('/api/internal/ai-worker/callback').send(payload);
        expect(noSig.status).toBe(401);

        const badSig = await request(app)
            .post('/api/internal/ai-worker/callback')
            .set('X-AutoLens-Signature', 'a'.repeat(64))
            .send(payload);
        expect(badSig.status).toBe(401);
    });

    test('accepts valid HMAC callback, persists vehicle_3d_models & 3D world-space pin anchors', async () => {
        const calls = [];
        pool.query.mockImplementation(async (sql, params) => {
            calls.push([String(sql), params]);
            if (String(sql).includes('SELECT id, slug, title, owner_user_id FROM vehicles_3d')) {
                return { rows: [{ id: 42, slug: 'civic-rs-2024', title: '2024 Honda Civic RS', owner_user_id: 7 }] };
            }
            if (String(sql).includes('INSERT INTO vehicle_3d_models')) {
                return {
                    rows: [{
                        vehicle_id: 42,
                        engine: 'gsplat_spz',
                        status: 'ready',
                        splat_url: 'https://cdn.autolens.pk/42/model.spz',
                        splat_preview_url: 'https://cdn.autolens.pk/42/preview.spz',
                        file_size_bytes: 5242880,
                        quality_psnr: 29.4,
                    }],
                };
            }
            return { rows: [] };
        });

        const payload = {
            vehicle_id: 42,
            job_id: 9,
            worker_job_id: 'gpu_run_123',
            engine: 'gsplat_spz',
            status: 'ready',
            splat_url: 'https://cdn.autolens.pk/42/model.spz',
            splat_preview_url: 'https://cdn.autolens.pk/42/preview.spz',
            point_count: 245000,
            file_size_bytes: 5242880,
            preview_size_bytes: 1310720,
            quality_psnr: 29.4,
            gpu_seconds: 112.5,
            hotspot_anchors: [{ id: 10, world_x: 0.45, world_y: 1.12, world_z: 1.65 }],
            defect_anchors: [{ id: 21, world_x: -0.88, world_y: 0.62, world_z: 0.42 }],
        };
        const { raw, sig } = signPayload(payload);

        const res = await request(app)
            .post('/api/internal/ai-worker/callback')
            .set('Content-Type', 'application/json')
            .set('X-AutoLens-Signature', `sha256=${sig}`)
            .send(raw);

        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);
        expect(res.body.model_3d.status).toBe('ready');
        expect(res.body.updated).toEqual({ hotspot_anchors: 1, defect_anchors: 1 });
        expect(calls.some(([q]) => q.includes('UPDATE vehicle_hotspots'))).toBe(true);
        expect(calls.some(([q]) => q.includes('UPDATE vehicle_defects'))).toBe(true);
        expect(calls.some(([q]) => q.includes('UPDATE processing_stage_logs'))).toBe(true);
    });
});

describe('Phase 10B — Showroom API returns model_3d & world_pos pins', () => {
    test('returns available model_3d and mode_3d_loaded telemetry accepted', async () => {
        pool.query.mockImplementation(async (sql) => {
            const q = String(sql);
            if (/FROM vehicles_3d v[\s\S]*WHERE v\.slug = \$1/.test(q)) {
                return {
                    rows: [{
                        id: 42,
                        slug: 'civic-rs-2024',
                        owner_user_id: 7,
                        title: '2024 Honda Civic RS',
                        make: 'Honda',
                        model: 'Civic',
                        model_year: 2024,
                        body_type: 'sedan',
                        city: 'Lahore',
                        asking_price: '9800000',
                        status: 'published',
                        verification_status: 'verified',
                        view_count: 20,
                        is_demo: false,
                    }],
                };
            }
            if (q.includes('FROM vehicle_spin_frames')) {
                return { rows: [{ id: 1, frame_index: 0, angle_deg: 0, preview_url: '/img/0.webp', high_res_url: '/img/0-hi.webp' }] };
            }
            if (q.includes('FROM vehicle_hotspots')) {
                return {
                    rows: [{
                        id: 10, hotspot_type: 'feature', view_mode: 'exterior', title: 'Sunroof',
                        frame_index: 0, x_pct: '50.00', y_pct: '20.00',
                        world_x: '0.0000', world_y: '1.4200', world_z: '0.1500',
                    }],
                };
            }
            if (q.includes('FROM vehicle_3d_models')) {
                return {
                    rows: [{
                        engine: 'gsplat_spz',
                        status: 'ready',
                        splat_url: 'https://cdn.autolens.pk/42/model.spz',
                        splat_preview_url: 'https://cdn.autolens.pk/42/preview.spz',
                        point_count: 210000,
                        file_size_bytes: 4800000,
                        preview_size_bytes: 1200000,
                        quality_psnr: '28.90',
                        default_camera_json: { position: [0, 1.35, 4.6], target: [0, 0.72, 0], fov: 38, minDistance: 1.6, maxDistance: 9.0 },
                    }],
                };
            }
            return { rows: [] };
        });

        const res = await request(app).get('/api/showroom/civic-rs-2024').set('x-auth-token', viewerToken);
        expect(res.status).toBe(200);
        expect(res.body.model_3d.available).toBe(true);
        expect(res.body.model_3d.splat_url).toBe('https://cdn.autolens.pk/42/model.spz');
        expect(res.body.model_3d.quality_psnr).toBe(28.9);
        expect(res.body.hotspots.features[0].world_pos).toEqual({ x: 0, y: 1.42, z: 0.15 });

        const tel = await request(app)
            .post('/api/showroom/civic-rs-2024/telemetry')
            .set('x-auth-token', viewerToken)
            .send({ event_type: 'mode_3d_loaded', source: 'whatsapp' });
        expect(tel.status).toBe(202);
    });
});
