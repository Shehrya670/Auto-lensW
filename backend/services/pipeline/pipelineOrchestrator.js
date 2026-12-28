/**
 * AutoLens Cloud AI Processing Pipeline Orchestrator (FR-PIPE-01 – FR-PIPE-06, UC-03)
 *
 * Stateful 6-stage pipeline with:
 *  - Per-stage exponential retry backoff (up to 3 attempts)
 *  - Graceful partial degradation (non-critical stage failure never blocks the 3D spin)
 *  - SLA tracking (< 5 minutes target = 300,000 ms)
 *  - Dynamic hooks for Modules C (CV), D (Voiceover), and E (Document Verification)
 *  - Automated completion notifications
 */
const pool = require('../../db');
const { notify, audit } = require('../../middleware/dealer');
const { processVehicleFrames } = require('./frameProcessor');
const { applyLicensePlatePrivacy, applyVirtualStudio } = require('./plateAndStudioService');

const SLA_TARGET_MS = 300_000;

const STAGE_DEFINITIONS = [
    { name: 'frame_packaging', label: '360° Frame Packaging & Multi-Res Tiers', critical: true, weight: 25 },
    { name: 'plate_privacy_mask', label: 'License Plate Privacy Masking', critical: false, weight: 10 },
    { name: 'virtual_studio', label: 'AI Virtual Studio Backdrop', critical: false, weight: 15 },
    { name: 'cv_condition_trim', label: 'CV Defect Mapping & Trim Classifier', critical: false, weight: 15 },
    { name: 'voiceover_bilingual', label: 'Bilingual Urdu/English AI Voiceover', critical: false, weight: 15 },
    { name: 'doc_verification', label: 'Document OCR & Anti-Fraud Checks', critical: false, weight: 10 },
    { name: 'gaussian_splat_3d', label: 'True Free-Orbit 3D Gaussian Splat (.spz)', critical: false, weight: 10 },
];

async function dispatchGaussianSplatJob(vehicleId, jobId, options = {}) {
    const workerUrl = process.env.AI_WORKER_URL;
    if (!workerUrl) {
        return { skipped: true, reason: 'ai_worker_unconfigured' };
    }

    const { rows: frames } = await pool.query(
        `SELECT frame_index, angle_deg, COALESCE(studio_url, masked_url, high_res_url, preview_url) AS image_url
         FROM vehicle_spin_frames
         WHERE vehicle_id = $1
         ORDER BY frame_index ASC`,
        [vehicleId]
    );

    await pool.query(
        `INSERT INTO vehicle_3d_models (vehicle_id, engine, status, error_message)
         VALUES ($1, 'gsplat_spz', 'queued', NULL)
         ON CONFLICT (vehicle_id) DO UPDATE
           SET status = 'queued', error_message = NULL, updated_at = now()`,
        [vehicleId]
    );

    const callbackBase = (process.env.PUBLIC_API_URL || process.env.API_URL || '').replace(/\/+$/, '');
    const res = await fetch(`${workerUrl.replace(/\/+$/, '')}/jobs/gaussian-3d`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            ...(process.env.AI_WORKER_API_KEY ? { Authorization: `Bearer ${process.env.AI_WORKER_API_KEY}` } : {}),
        },
        body: JSON.stringify({
            vehicle_id: vehicleId,
            job_id: jobId,
            frames,
            video_url: options.walkaroundVideoUrl || null,
            callback_url: callbackBase ? `${callbackBase}/api/internal/ai-worker/callback` : null,
        }),
    });
    if (!res.ok) {
        throw new Error(`AI Worker 3DGS responded with ${res.status}`);
    }
    const payload = await res.json();
    if (payload?.worker_job_id) {
        await pool.query(
            `UPDATE vehicle_3d_models SET worker_job_id = $1 WHERE vehicle_id = $2`,
            [payload.worker_job_id, vehicleId]
        );
    }
    return {
        dispatched: true,
        worker_job_id: payload?.worker_job_id || null,
        engine: 'gsplat_spz',
    };
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function runStageWithRetry(fn, { maxRetries = 3, baseDelayMs = 15 } = {}) {
    let lastErr;
    for (let attempt = 1; attempt <= maxRetries; attempt += 1) {
        try {
            const output = await fn(attempt);
            return { ok: true, attempts: attempt, output };
        } catch (err) {
            lastErr = err;
            if (attempt < maxRetries && baseDelayMs > 0) {
                await sleep(baseDelayMs * Math.pow(2, attempt - 1));
            }
        }
    }
    return { ok: false, attempts: maxRetries, error: lastErr };
}

function loadOptionalModule(relPath) {
    try {
        // eslint-disable-next-line global-require, import/no-dynamic-require
        return require(relPath);
    } catch (err) {
        if (err && err.code === 'MODULE_NOT_FOUND') return null;
        throw err;
    }
}

async function createJobRecord(vehicleId, options = {}) {
    const studioMode = options.studioMode || 'none';
    const plateMode = options.plateMode || 'blur';
    const { rows: [job] } = await pool.query(
        `INSERT INTO processing_jobs
            (vehicle_id, triggered_by, status, current_stage, progress_pct, studio_mode, plate_mode, sla_target_ms)
         VALUES ($1, $2, 'queued', $3, 0, $4, $5, $6)
         RETURNING *`,
        [vehicleId, options.userId || null, STAGE_DEFINITIONS[0].name, studioMode, plateMode, SLA_TARGET_MS]
    );

    for (const s of STAGE_DEFINITIONS) {
        await pool.query(
            `INSERT INTO processing_stage_logs (job_id, stage_name, status)
             VALUES ($1, $2, 'pending')
             ON CONFLICT (job_id, stage_name) DO NOTHING`,
            [job.id, s.name]
        );
    }

    return job;
}

async function executeProcessingJob(job, options = {}) {
    const startedAt = Date.now();
    const retryOpts = {
        maxRetries: options.maxRetries ?? 3,
        baseDelayMs: options.baseDelayMs ?? (process.env.NODE_ENV === 'test' ? 1 : 250),
    };
    const stageOverrides = options.stageRunners || {};

    await pool.query(
        `UPDATE processing_jobs SET status = 'running', started_at = now() WHERE id = $1`,
        [job.id]
    );

    const vRes = await pool.query(
        `SELECT v.id, v.slug, v.title, v.owner_user_id, v.dealer_id, v.status,
                d.verification_status AS dealer_verification_status
         FROM vehicles_3d v
         LEFT JOIN dealers d ON d.id = v.dealer_id
         WHERE v.id = $1`,
        [job.vehicle_id]
    );
    const vehicle = vRes.rows[0] || { id: job.vehicle_id, owner_user_id: options.userId };

    const runners = {
        frame_packaging: stageOverrides.frame_packaging || (() => processVehicleFrames(job.vehicle_id)),
        plate_privacy_mask:
            stageOverrides.plate_privacy_mask ||
            (() => applyLicensePlatePrivacy(job.vehicle_id, {
                plateMode: job.plate_mode,
                dealerLogoUrl: options.dealerLogoUrl || null,
            })),
        virtual_studio:
            stageOverrides.virtual_studio ||
            (() => applyVirtualStudio(job.vehicle_id, {
                studioMode: job.studio_mode,
                dealerTheme: options.dealerTheme || null,
            })),
        cv_condition_trim:
            stageOverrides.cv_condition_trim ||
            (async () => {
                const cvMod = loadOptionalModule('../cvService');
                if (!cvMod?.runConditionAndTrimAnalysis) return { skipped: true, reason: 'cv_module_pending' };
                return cvMod.runConditionAndTrimAnalysis(job.vehicle_id);
            }),
        voiceover_bilingual:
            stageOverrides.voiceover_bilingual ||
            (async () => {
                const voMod = loadOptionalModule('../voiceoverService');
                if (!voMod?.generateBilingualVoiceovers) return { skipped: true, reason: 'voiceover_module_pending' };
                return voMod.generateBilingualVoiceovers(job.vehicle_id);
            }),
        doc_verification:
            stageOverrides.doc_verification ||
            (async () => {
                const verMod = loadOptionalModule('../verificationService');
                if (!verMod?.runVehicleDocumentVerification) return { skipped: true, reason: 'doc_module_pending' };
                return verMod.runVehicleDocumentVerification(job.vehicle_id, options.documentChunks || []);
            }),
        gaussian_splat_3d:
            stageOverrides.gaussian_splat_3d ||
            (() => dispatchGaussianSplatJob(job.vehicle_id, job.id, options)),
    };

    let progress = 0;
    let totalRetriesUsed = 0;
    let degradedStages = [];
    let criticalError = null;
    const stageResults = [];

    for (const def of STAGE_DEFINITIONS) {
        const stageStart = Date.now();
        await pool.query(
            `UPDATE processing_jobs SET current_stage = $1 WHERE id = $2`,
            [def.name, job.id]
        );
        await pool.query(
            `UPDATE processing_stage_logs SET status = 'running', updated_at = now() WHERE job_id = $1 AND stage_name = $2`,
            [job.id, def.name]
        );

        const outcome = await runStageWithRetry(runners[def.name], retryOpts);
        const durationMs = Date.now() - stageStart;
        totalRetriesUsed += Math.max(0, outcome.attempts - 1);

        if (outcome.ok) {
            const isSkipped = Boolean(outcome.output && outcome.output.skipped);
            const stageStatus = isSkipped ? 'skipped' : 'completed';
            progress = Math.min(100, progress + def.weight);

            await pool.query(
                `UPDATE processing_stage_logs
                 SET status = $1, attempts = $2, duration_ms = $3, output_json = $4::jsonb, error_message = NULL, updated_at = now()
                 WHERE job_id = $5 AND stage_name = $6`,
                [stageStatus, outcome.attempts, durationMs, JSON.stringify(outcome.output || {}), job.id, def.name]
            );
            await pool.query(
                `UPDATE processing_jobs SET progress_pct = $1, retry_count = $2 WHERE id = $3`,
                [progress, totalRetriesUsed, job.id]
            );
            stageResults.push({ stage_name: def.name, status: stageStatus, attempts: outcome.attempts, duration_ms: durationMs, output: outcome.output || {} });
        } else {
            const errMsg = outcome.error?.message || 'Stage execution failed';
            const stageStatus = def.critical ? 'failed' : 'degraded';

            await pool.query(
                `UPDATE processing_stage_logs
                 SET status = $1, attempts = $2, duration_ms = $3, error_message = $4, updated_at = now()
                 WHERE job_id = $5 AND stage_name = $6`,
                [stageStatus, outcome.attempts, durationMs, errMsg, job.id, def.name]
            );
            stageResults.push({ stage_name: def.name, status: stageStatus, attempts: outcome.attempts, duration_ms: durationMs, error: errMsg });

            if (def.critical) {
                criticalError = `${def.name}: ${errMsg}`;
                break;
            }
            degradedStages.push(`${def.name}: ${errMsg}`);
            progress = Math.min(100, progress + def.weight);
            await pool.query(
                `UPDATE processing_jobs SET progress_pct = $1, retry_count = $2 WHERE id = $3`,
                [progress, totalRetriesUsed, job.id]
            );
        }
    }

    const totalDurationMs = Date.now() - startedAt;
    const withinSla = totalDurationMs <= SLA_TARGET_MS;
    const finalStatus = criticalError
        ? 'failed'
        : degradedStages.length > 0
            ? 'completed_degraded'
            : 'completed';
    const errorSummary = criticalError || (degradedStages.length ? degradedStages.join(' | ') : null);

    await pool.query(
        `UPDATE processing_jobs
         SET status = $1, current_stage = NULL, progress_pct = $2, retry_count = $3,
             total_duration_ms = $4, error_summary = $5, completed_at = now()
         WHERE id = $6`,
        [finalStatus, criticalError ? progress : 100, totalRetriesUsed, totalDurationMs, errorSummary, job.id]
    );

    const nextVehicleStatus = criticalError ? 'draft' : 'ready';
    await pool.query(
        `UPDATE vehicles_3d SET status = $1 WHERE id = $2`,
        [nextVehicleStatus, job.vehicle_id]
    );

    if (vehicle.owner_user_id) {
        await notify(
            vehicle.owner_user_id,
            criticalError ? 'processing_failed' : 'processing_complete',
            criticalError ? '3D Showroom Processing Failed' : 'Your 3D Showroom is Ready!',
            criticalError
                ? `Processing failed for ${vehicle.title || `Vehicle #${job.vehicle_id}`}: ${criticalError}`
                : `${vehicle.title || `Vehicle #${job.vehicle_id}`} finished AI processing (${finalStatus}) in ${Math.max(1, Math.round(totalDurationMs / 1000))}s.`,
            vehicle.slug ? `/car/${vehicle.slug}` : '/capture'
        );
    }

    await audit(options.userId || vehicle.owner_user_id || null, `pipeline.${finalStatus}`, 'vehicle_3d', job.vehicle_id, {
        job_id: job.id,
        duration_ms: totalDurationMs,
        within_sla: withinSla,
        degraded_count: degradedStages.length,
    });

    return {
        id: job.id,
        vehicle_id: job.vehicle_id,
        status: finalStatus,
        progress_pct: criticalError ? progress : 100,
        retry_count: totalRetriesUsed,
        total_duration_ms: totalDurationMs,
        sla_target_ms: SLA_TARGET_MS,
        within_sla: withinSla,
        error_summary: errorSummary,
        vehicle_status: nextVehicleStatus,
        stages: stageResults,
    };
}

async function enqueueProcessingJob(vehicleId, options = {}) {
    const job = await createJobRecord(vehicleId, options);
    // Execute inline when requested or in test/dev so caller gets deterministic state without orphan background timers
    if (options.asyncMode === true) {
        setImmediate(() => {
            executeProcessingJob(job, options).catch((err) => {
                console.error('Background processing job error:', err);
            });
        });
        return {
            id: job.id,
            vehicle_id: job.vehicle_id,
            status: 'queued',
            progress_pct: 0,
            sla_target_ms: SLA_TARGET_MS,
        };
    }
    return executeProcessingJob(job, options);
}

async function getLatestJobStatus(vehicleId) {
    const { rows: jobs } = await pool.query(
        `SELECT * FROM processing_jobs WHERE vehicle_id = $1 ORDER BY created_at DESC, id DESC LIMIT 1`,
        [vehicleId]
    );
    if (!jobs.length) return null;
    const job = jobs[0];
    const { rows: stages } = await pool.query(
        `SELECT stage_name, status, attempts, duration_ms, output_json, error_message, updated_at
         FROM processing_stage_logs
         WHERE job_id = $1
         ORDER BY id ASC`,
        [job.id]
    );
    return {
        ...job,
        within_sla: job.total_duration_ms !== null ? Number(job.total_duration_ms) <= Number(job.sla_target_ms || SLA_TARGET_MS) : null,
        stages: stages.map((s) => ({
            ...s,
            label: STAGE_DEFINITIONS.find((d) => d.name === s.stage_name)?.label || s.stage_name,
        })),
    };
}

module.exports = {
    SLA_TARGET_MS,
    STAGE_DEFINITIONS,
    runStageWithRetry,
    dispatchGaussianSplatJob,
    createJobRecord,
    executeProcessingJob,
    enqueueProcessingJob,
    getLatestJobStatus,
};
