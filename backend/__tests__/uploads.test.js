/**
 * AutoLens Phase 2 Tests — Guided Capture Studio, Liveness & Resumable Upload API
 */
process.env.JWT_SECRET = 'test-secret-key';
process.env.NODE_ENV = 'test';

const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const request = require('supertest');

jest.mock('../db', () => ({
    query: jest.fn(),
    connect: jest.fn(),
}));

const pool = require('../db');
const app = require('../server');
const {
    sha256Hex,
    verifyChunkChecksum,
    computeAngularCoverage,
    validateCaptureLiveness,
} = require('../services/livenessService');

const sellerToken = jwt.sign({ user: { id: 20, email: 'seller@autolens.pk', user_type: 'seller' } }, process.env.JWT_SECRET);

function makeExteriorChunks(count = 12, overrides = {}) {
    const start = Date.now() - count * 2500;
    return Array.from({ length: count }, (_, idx) => ({
        chunk_index: idx,
        asset_kind: 'exterior_frame',
        storage_url: `https://cdn.autolens.pk/f_${idx}.jpg`,
        sha256_checksum: sha256Hex(`frame-${idx}`),
        byte_size: 120000,
        asset_meta: {
            frame_index: idx,
            angle_deg: Math.round((idx * 360) / count) % 360,
            captured_at: new Date(start + idx * 2500).toISOString(),
            blur_score: 0.9,
            camera_only: true,
            ...overrides,
        },
    }));
}

describe('Phase 2 — livenessService pure checks', () => {
    test('verifyChunkChecksum validates matching SHA-256 and rejects tampered payloads', () => {
        const digest = sha256Hex('chunk-binary-content');
        expect(verifyChunkChecksum('chunk-binary-content', digest)).toBe(true);
        expect(verifyChunkChecksum('tampered-content', digest)).toBe(false);
        expect(verifyChunkChecksum('anything', 'not-a-hex-digest')).toBe(false);
    });

    test('computeAngularCoverage calculates circular coverage accurately', () => {
        expect(computeAngularCoverage([0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330])).toBe(330);
        expect(computeAngularCoverage([0, 20, 40])).toBe(40);
        expect(computeAngularCoverage([])).toBe(0);
    });

    test('rejects gallery uploads in verified_live mode (FR-CAP-08)', () => {
        const chunks = makeExteriorChunks(12);
        const res = validateCaptureLiveness({
            scanMode: 'verified_live',
            manifest: { camera_only: false, gallery_import_detected: true, gyro_continuity_score: 0.9 },
            chunks,
        });
        expect(res.passed).toBe(false);
        expect(res.status).toBe('rejected');
        expect(res.reasons.some((r) => r.code === 'GALLERY_UPLOAD_BLOCKED')).toBe(true);
    });

    test('rejects broken timestamp sequence and spoofed gyro continuity', () => {
        const chunks = makeExteriorChunks(10);
        chunks[5].asset_meta.captured_at = new Date(Date.now() - 999999).toISOString();
        const res = validateCaptureLiveness({
            scanMode: 'verified_live',
            manifest: { camera_only: true, gyro_continuity_score: 0.15 },
            chunks,
        });
        expect(res.passed).toBe(false);
        expect(res.reasons.map((r) => r.code)).toEqual(
            expect.arrayContaining(['BROKEN_TIMESTAMP_SEQUENCE', 'SPOOFED_MOTION_CONTINUITY'])
        );
    });

    test('passes clean 12-angle walkaround with all 4 required proof shots', () => {
        const chunks = [
            ...makeExteriorChunks(12),
            ...['odometer', 'engine_bay', 'trunk_spare', 'tire_tread'].map((p, i) => ({
                chunk_index: 12 + i,
                asset_kind: 'proof_shot',
                storage_url: `https://cdn.autolens.pk/${p}.jpg`,
                asset_meta: { proof_type: p },
            })),
        ];
        const res = validateCaptureLiveness({
            scanMode: 'verified_live',
            manifest: { camera_only: true, gyro_continuity_score: 0.92 },
            chunks,
        });
        expect(res.passed).toBe(true);
        expect(res.status).toBe('passed');
        expect(res.metrics.missing_proof_shots).toEqual([]);
    });
});

describe('Phase 2 — Resumable Chunked Upload API (/api/uploads)', () => {
    let sessions;
    let chunksBySession;

    beforeEach(() => {
        jest.clearAllMocks();
        sessions = new Map();
        chunksBySession = new Map();

        pool.query.mockImplementation(async (sql, params = []) => {
            const q = String(sql);

            // Ownership lookup on vehicle
            if (q.includes('FROM vehicles_3d v') && q.includes('WHERE v.id = $1 AND v.owner_user_id = $2')) {
                if (params[0] === 101 && params[1] === 20) {
                    return {
                        rows: [{ id: 101, slug: 'toyota-corolla-2024', owner_user_id: 20, dealer_id: null, dealer_verification_status: null }],
                    };
                }
                return { rows: [] };
            }

            // Create session
            if (q.includes('INSERT INTO capture_upload_sessions')) {
                const row = {
                    id: params[0],
                    vehicle_id: params[1],
                    user_id: params[2],
                    scan_mode: params[3],
                    total_chunks: params[4],
                    chunk_size_bytes: params[5],
                    received_chunks: 0,
                    status: 'uploading',
                    liveness_status: 'pending',
                    liveness_notes: null,
                    expires_at: new Date(Date.now() + 3600_000).toISOString(),
                };
                sessions.set(row.id, row);
                chunksBySession.set(row.id, new Map());
                return { rows: [row] };
            }

            // Load owned session
            if (q.includes('FROM capture_upload_sessions s') && q.includes('WHERE s.id = $1 AND s.user_id = $2')) {
                const s = sessions.get(params[0]);
                if (!s || s.user_id !== params[1]) return { rows: [] };
                return { rows: [{ ...s, vehicle_slug: 'toyota-corolla-2024', owner_user_id: 20, dealer_id: null, dealer_verification_status: null }] };
            }

            // Upsert chunk
            if (q.includes('INSERT INTO capture_upload_chunks')) {
                const map = chunksBySession.get(params[0]);
                map.set(params[1], {
                    session_id: params[0],
                    chunk_index: params[1],
                    asset_kind: params[2],
                    asset_meta: JSON.parse(params[3]),
                    sha256_checksum: params[4],
                    byte_size: params[5],
                    storage_url: params[6],
                    uploaded_at: new Date().toISOString(),
                });
                return { rows: [] };
            }

            // Count chunks
            if (q.includes('SELECT COUNT(*)::int AS n FROM capture_upload_chunks')) {
                const map = chunksBySession.get(params[0]);
                return { rows: [{ n: map ? map.size : 0 }] };
            }

            // List chunks
            if (q.includes('FROM capture_upload_chunks') && q.includes('ORDER BY chunk_index ASC')) {
                const map = chunksBySession.get(params[0]) || new Map();
                return { rows: [...map.values()].sort((a, b) => a.chunk_index - b.chunk_index) };
            }

            // Update session
            if (q.includes('UPDATE capture_upload_sessions SET received_chunks')) {
                const s = sessions.get(params[1]);
                if (s) s.received_chunks = params[0];
                return { rows: [] };
            }

            if (q.includes('UPDATE capture_upload_sessions')) {
                const sid = params[params.length - 1];
                const s = sessions.get(sid);
                if (s) {
                    if (q.includes("status = 'failed'")) {
                        s.status = 'failed';
                        s.liveness_status = 'rejected';
                    } else if (q.includes("status = 'completed'")) {
                        s.status = 'completed';
                        s.liveness_status = params[0];
                    }
                }
                return { rows: [] };
            }

            // Pipeline / audit / frames / panoramas / hotspots / vehicles updates
            if (q.includes('INSERT INTO processing_jobs')) {
                return { rows: [{ id: 1, vehicle_id: params[0], status: 'queued', studio_mode: params[3], plate_mode: params[4], sla_target_ms: params[5] }] };
            }
            if (q.includes('FROM vehicle_spin_frames')) {
                return { rows: [{ id: 1, frame_index: 0, angle_deg: 0, preview_url: 'https://cdn.autolens.pk/c0.jpg', high_res_url: 'https://cdn.autolens.pk/c0.jpg' }] };
            }
            return { rows: [{ id: 1 }] };
        });
    });

    test('creates session, rejects bad checksum, supports idempotent retry & resume status', async () => {
        const createRes = await request(app)
            .post('/api/uploads/sessions')
            .set('Authorization', `Bearer ${sellerToken}`)
            .send({ vehicle_id: 101, total_chunks: 2, scan_mode: 'standard' });

        expect(createRes.status).toBe(201);
        const sessionId = createRes.body.session.id;

        // Bad SHA-256 mismatch
        const badRes = await request(app)
            .put(`/api/uploads/sessions/${sessionId}/chunks/0`)
            .set('Authorization', `Bearer ${sellerToken}`)
            .send({
                asset_kind: 'exterior_frame',
                sha256_checksum: '0'.repeat(64),
                byte_size: 10,
                storage_url: 'https://cdn.autolens.pk/f0.jpg',
                payload: 'real-data',
            });
        expect(badRes.status).toBe(400);
        expect(badRes.body.code).toBe('CHECKSUM_MISMATCH');

        // Valid chunk 0 + idempotent retry
        const validDigest = crypto.createHash('sha256').update('real-data').digest('hex');
        for (let attempt = 0; attempt < 2; attempt += 1) {
            const okRes = await request(app)
                .put(`/api/uploads/sessions/${sessionId}/chunks/0`)
                .set('Authorization', `Bearer ${sellerToken}`)
                .send({
                    asset_kind: 'exterior_frame',
                    sha256_checksum: validDigest,
                    byte_size: 9,
                    storage_url: 'https://cdn.autolens.pk/f0.jpg',
                    payload: 'real-data',
                    asset_meta: { frame_index: 0, angle_deg: 0 },
                });
            expect(okRes.status).toBe(200);
            expect(okRes.body.received_chunks).toBe(1);
        }

        // Resume query shows chunk 1 still missing
        const statusRes = await request(app)
            .get(`/api/uploads/sessions/${sessionId}`)
            .set('Authorization', `Bearer ${sellerToken}`);
        expect(statusRes.status).toBe(200);
        expect(statusRes.body.session.received_indices).toEqual([0]);
        expect(statusRes.body.session.missing_indices).toEqual([1]);

        // Completing early returns 409 MISSING_CHUNKS
        const earlyRes = await request(app)
            .post(`/api/uploads/sessions/${sessionId}/complete`)
            .set('Authorization', `Bearer ${sellerToken}`)
            .send({});
        expect(earlyRes.status).toBe(409);
        expect(earlyRes.body.code).toBe('MISSING_CHUNKS');
        expect(earlyRes.body.missing_chunks).toEqual([1]);
    });

    test('completes full 8-frame verified live upload and blocks gallery spoof attempts', async () => {
        // 1. Gallery spoof rejected with 422
        const s1 = (await request(app)
            .post('/api/uploads/sessions')
            .set('Authorization', `Bearer ${sellerToken}`)
            .send({ vehicle_id: 101, total_chunks: 8, scan_mode: 'verified_live' })).body.session.id;

        const base = Date.now() - 20000;
        for (let i = 0; i < 8; i += 1) {
            const data = `frame-${i}`;
            await request(app)
                .put(`/api/uploads/sessions/${s1}/chunks/${i}`)
                .set('Authorization', `Bearer ${sellerToken}`)
                .send({
                    asset_kind: 'exterior_frame',
                    sha256_checksum: sha256Hex(data),
                    byte_size: data.length,
                    storage_url: `https://cdn.autolens.pk/f${i}.jpg`,
                    payload: data,
                    asset_meta: { frame_index: i, angle_deg: i * 45, captured_at: new Date(base + i * 2500).toISOString() },
                });
        }

        const spoofRes = await request(app)
            .post(`/api/uploads/sessions/${s1}/complete`)
            .set('Authorization', `Bearer ${sellerToken}`)
            .send({ liveness_manifest: { camera_only: false, gallery_import_detected: true } });
        expect(spoofRes.status).toBe(422);
        expect(spoofRes.body.code).toBe('LIVENESS_REJECTED');

        // 2. Clean live scan succeeds and transitions vehicle to processing
        const s2 = (await request(app)
            .post('/api/uploads/sessions')
            .set('Authorization', `Bearer ${sellerToken}`)
            .send({ vehicle_id: 101, total_chunks: 10, scan_mode: 'verified_live' })).body.session.id;

        for (let i = 0; i < 8; i += 1) {
            const data = `clean-${i}`;
            await request(app)
                .put(`/api/uploads/sessions/${s2}/chunks/${i}`)
                .set('Authorization', `Bearer ${sellerToken}`)
                .send({
                    asset_kind: 'exterior_frame',
                    sha256_checksum: sha256Hex(data),
                    byte_size: data.length,
                    storage_url: `https://cdn.autolens.pk/c${i}.jpg`,
                    payload: data,
                    asset_meta: { frame_index: i, angle_deg: i * 45, captured_at: new Date(base + i * 2500).toISOString() },
                });
        }
        await request(app)
            .put(`/api/uploads/sessions/${s2}/chunks/8`)
            .set('Authorization', `Bearer ${sellerToken}`)
            .send({
                asset_kind: 'interior_panorama',
                sha256_checksum: sha256Hex('pano'),
                byte_size: 4,
                storage_url: 'https://cdn.autolens.pk/pano.jpg',
                payload: 'pano',
            });
        await request(app)
            .put(`/api/uploads/sessions/${s2}/chunks/9`)
            .set('Authorization', `Bearer ${sellerToken}`)
            .send({
                asset_kind: 'proof_shot',
                sha256_checksum: sha256Hex('odo'),
                byte_size: 3,
                storage_url: 'https://cdn.autolens.pk/odo.jpg',
                payload: 'odo',
                asset_meta: { proof_type: 'odometer' },
            });

        const doneRes = await request(app)
            .post(`/api/uploads/sessions/${s2}/complete`)
            .set('Authorization', `Bearer ${sellerToken}`)
            .send({ liveness_manifest: { camera_only: true, gyro_continuity_score: 0.92 } });

        expect(doneRes.status).toBe(200);
        expect(doneRes.body.status).toBe('processing');
        expect(doneRes.body.saved).toMatchObject({
            exterior_frames: 8,
            has_interior: true,
            proof_shots: 1,
            documents: 0,
            duplicate_frame_alerts: 0,
        });
    });
});
