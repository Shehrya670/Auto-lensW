/**
 * AutoLens Phase 3 Tests — Cloud AI Processing Pipeline, Retry Backoff,
 * Graceful Partial Degradation, License Plate Privacy & Virtual Studio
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
const {
    runStageWithRetry,
    enqueueProcessingJob,
} = require('../services/pipeline/pipelineOrchestrator');
const { applyLicensePlatePrivacy, applyVirtualStudio } = require('../services/pipeline/plateAndStudioService');

const sellerToken = jwt.sign({ user: { id: 30, email: 'owner@autolens.pk', user_type: 'seller' } }, process.env.JWT_SECRET);

describe('Phase 3 — Cloud AI Processing Pipeline', () => {
    let frames;
    let jobs;
    let stageLogs;

    beforeEach(() => {
        jest.clearAllMocks();
        delete process.env.STUDIO_AI_API_URL;
        frames = [
            { id: 1, frame_index: 0, angle_deg: 0, preview_url: 'https://cdn.autolens.pk/f0.jpg', high_res_url: 'https://cdn.autolens.pk/f0_hi.jpg', masked_url: null, studio_url: null },
            { id: 2, frame_index: 1, angle_deg: 90, preview_url: 'https://cdn.autolens.pk/f1.jpg', high_res_url: 'https://cdn.autolens.pk/f1_hi.jpg', masked_url: null, studio_url: null },
            { id: 3, frame_index: 2, angle_deg: 180, preview_url: 'https://cdn.autolens.pk/f2.jpg', high_res_url: 'https://cdn.autolens.pk/f2_hi.jpg', masked_url: null, studio_url: null },
        ];
        jobs = [];
        stageLogs = new Map();

        pool.query.mockImplementation(async (sql, params = []) => {
            const q = String(sql);

            if (q.includes('INSERT INTO processing_jobs')) {
                const job = {
                    id: jobs.length + 1,
                    vehicle_id: params[0],
                    triggered_by: params[1],
                    status: 'queued',
                    current_stage: params[2],
                    progress_pct: 0,
                    studio_mode: params[3],
                    plate_mode: params[4],
                    sla_target_ms: params[5],
                    retry_count: 0,
                    total_duration_ms: null,
                    error_summary: null,
                };
                jobs.push(job);
                stageLogs.set(job.id, []);
                return { rows: [job] };
            }

            if (q.includes('INSERT INTO processing_stage_logs')) {
                const list = stageLogs.get(params[0]) || [];
                list.push({ job_id: params[0], stage_name: params[1], status: 'pending', attempts: 0, duration_ms: null, output_json: {}, error_message: null });
                stageLogs.set(params[0], list);
                return { rows: [] };
            }

            if (q.includes('UPDATE processing_stage_logs')) {
                const jobId = params[params.length - 2];
                const stageName = params[params.length - 1];
                const list = stageLogs.get(jobId) || [];
                const target = list.find((s) => s.stage_name === stageName);
                if (target) {
                    if (q.includes("status = 'running'")) target.status = 'running';
                    else {
                        target.status = params[0];
                        target.attempts = params[1];
                        target.duration_ms = params[2];
                    }
                }
                return { rows: [] };
            }

            if (q.includes('UPDATE processing_jobs') && q.includes('completed_at = now()')) {
                const job = jobs.find((j) => j.id === params[5]);
                if (job) {
                    job.status = params[0];
                    job.progress_pct = params[1];
                    job.retry_count = params[2];
                    job.total_duration_ms = params[3];
                    job.error_summary = params[4];
                }
                return { rows: [] };
            }

            if (q.includes('FROM processing_jobs WHERE vehicle_id = $1')) {
                const match = [...jobs].reverse().find((j) => j.vehicle_id === params[0]);
                return { rows: match ? [match] : [] };
            }

            if (q.includes('FROM processing_stage_logs')) {
                return { rows: stageLogs.get(params[0]) || [] };
            }

            if (q.includes('FROM vehicles_3d') && (q.includes('WHERE v.id = $1') || q.includes('WHERE id = $1')) && !q.includes('owner_user_id = $2')) {
                return { rows: [{ id: params[0], slug: 'demo-car', title: 'Toyota Corolla 2024', make: 'Toyota', model: 'Corolla', variant_name: 'Altis X', model_year: 2024, city: 'Islamabad', asking_price: 6500000, owner_user_id: 30, dealer_id: null, status: 'processing', verification_status: 'verified' }] };
            }

            if (q.includes('INSERT INTO vehicle_voiceovers')) {
                return { rows: [{ language: params[1], script_text: params[2], duration_sec: params[6] }] };
            }

            if (q.includes('FROM vehicles_3d WHERE id = $1 AND owner_user_id = $2')) {
                if (params[0] === 400 && params[1] === 30) {
                    return { rows: [{ id: 400, slug: 'demo-car', owner_user_id: 30, dealer_id: null, status: 'ready' }] };
                }
                return { rows: [] };
            }

            if (q.includes('FROM vehicle_spin_frames') && q.includes('WHERE vehicle_id = $1')) {
                return { rows: frames };
            }

            if (q.includes('UPDATE vehicle_spin_frames SET masked_url')) {
                const f = frames.find((x) => x.id === params[1]);
                if (f) f.masked_url = params[0];
                return { rows: [] };
            }

            if (q.includes('UPDATE vehicle_spin_frames SET studio_url')) {
                const f = frames.find((x) => x.id === params[1]);
                if (f) f.studio_url = params[0];
                return { rows: [] };
            }

            return { rows: [] };
        });
    });

    test('runStageWithRetry retries transient failures up to 3x and succeeds on attempt 3', async () => {
        let calls = 0;
        const res = await runStageWithRetry(async () => {
            calls += 1;
            if (calls < 3) throw new Error(`transient-${calls}`);
            return { ok_data: true };
        }, { maxRetries: 3, baseDelayMs: 1 });

        expect(res.ok).toBe(true);
        expect(res.attempts).toBe(3);
        expect(res.output).toEqual({ ok_data: true });
    });

    test('masks front & rear plates while preserving raw preview/high-res URLs (FR-PIPE-05)', async () => {
        const res = await applyLicensePlatePrivacy(400, { plateMode: 'blur' });
        expect(res.frames_masked).toBe(2); // 0° front and 180° rear, not 90° side
        expect(res.raw_preserved).toBe(true);
        expect(frames[0].masked_url).toContain('plate_mask=blur');
        expect(frames[1].masked_url).toBeNull();
        expect(frames[2].masked_url).toContain('plate_mask=blur');
        expect(frames[0].high_res_url).toBe('https://cdn.autolens.pk/f0_hi.jpg');
    });

    test('applies AI Virtual Studio across all spin frames (FR-PIPE-06)', async () => {
        const res = await applyVirtualStudio(400, { studioMode: 'studio_clean' });
        expect(res.frames_processed).toBe(3);
        expect(frames.every((f) => f.studio_url && f.studio_url.includes('studio=studio_clean'))).toBe(true);
    });

    test('degrades gracefully when a non-critical stage fails 3 times without blocking 3D spin', async () => {
        const result = await enqueueProcessingJob(400, {
            userId: 30,
            studioMode: 'studio_clean',
            plateMode: 'blur',
            baseDelayMs: 1,
            stageRunners: {
                virtual_studio: async () => { throw new Error('studio gpu timeout'); },
            },
        });

        expect(result.status).toBe('completed_degraded');
        expect(result.vehicle_status).toBe('ready');
        expect(result.within_sla).toBe(true);
        expect(result.retry_count).toBeGreaterThanOrEqual(2);
        expect(result.error_summary).toContain('virtual_studio: studio gpu timeout');
        const studioStage = result.stages.find((s) => s.stage_name === 'virtual_studio');
        expect(studioStage.status).toBe('degraded');
        expect(studioStage.attempts).toBe(3);
    });

    test('GET /api/vehicles/:id/processing & POST /retry enforce ownership and return live status', async () => {
        await enqueueProcessingJob(400, { userId: 30, studioMode: 'none', plateMode: 'blur', baseDelayMs: 1 });

        const getRes = await request(app)
            .get('/api/vehicles/400/processing')
            .set('Authorization', `Bearer ${sellerToken}`);
        expect(getRes.status).toBe(200);
        expect(getRes.body.job.status).toBe('completed');
        expect(getRes.body.job.stages.length).toBe(7);

        const retryRes = await request(app)
            .post('/api/vehicles/400/processing/retry')
            .set('Authorization', `Bearer ${sellerToken}`)
            .send({ studio_mode: 'studio_clean', plate_mode: 'blur' });
        expect(retryRes.status).toBe(202);
        expect(retryRes.body.job.status).toBe('completed');
    });
});
