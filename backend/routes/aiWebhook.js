/**
 * AutoLens Internal AI Worker Callback Webhook — /api/internal/ai-worker/callback
 * Phase 10B: Signed HMAC-SHA256 ingestion endpoint for the Python GPU Worker
 * (ai-worker/pipelines/gaussian_3d.py & fast_spin.py).
 *
 * Updates:
 *  - vehicle_3d_models status, .spz URLs, quality PSNR, default camera & bounds
 *  - vehicle_spin_frames (if updated masked/studio frames are delivered asynchronously)
 *  - vehicle_hotspots / vehicle_defects 3D world-space anchor coordinates (world_x/y/z)
 *  - processing_stage_logs (for the gaussian_splat_3d stage)
 */
const crypto = require('crypto');
const express = require('express');
const { body } = require('express-validator');
const pool = require('../db');
const { validate } = require('../middleware/validate');
const { notify, audit } = require('../middleware/dealer');

const router = express.Router();

function verifyWebhookSignature(req, res, next) {
    const secret = process.env.AI_WORKER_WEBHOOK_SECRET;
    if (!secret) {
        return res.status(503).json({
            success: false,
            code: 'WEBHOOK_SECRET_MISSING',
            error: 'AI_WORKER_WEBHOOK_SECRET is not configured on this server.',
        });
    }

    const headerSig = String(req.headers['x-autolens-signature'] || '').trim();
    if (!headerSig) {
        return res.status(401).json({
            success: false,
            code: 'MISSING_SIGNATURE',
            error: 'Missing X-AutoLens-Signature header.',
        });
    }

    const rawBody = req.rawBody || Buffer.from(JSON.stringify(req.body || {}), 'utf8');
    const expectedHex = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
    const providedHex = headerSig.replace(/^sha256=/i, '');

    if (!/^[a-fA-F0-9]{64}$/.test(providedHex)) {
        return res.status(401).json({
            success: false,
            code: 'INVALID_SIGNATURE',
            error: 'Malformed webhook signature.',
        });
    }

    const a = Buffer.from(expectedHex, 'hex');
    const b = Buffer.from(providedHex.toLowerCase(), 'hex');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        return res.status(401).json({
            success: false,
            code: 'INVALID_SIGNATURE',
            error: 'Webhook HMAC signature verification failed.',
        });
    }

    return next();
}

const VALID_MODEL_STATUSES = ['queued', 'extracting_poses', 'training', 'compressing', 'ready', 'failed'];
const VALID_ENGINES = ['gsplat_spz', 'gsplat_ksplat', 'glb'];

router.post(
    '/callback',
    verifyWebhookSignature,
    [
        body('vehicle_id').isInt({ min: 1 }).toInt(),
        body('job_id').optional({ values: 'null' }).isInt({ min: 1 }).toInt(),
        body('worker_job_id').optional({ values: 'falsy' }).isString().trim().isLength({ max: 120 }),
        body('engine').optional({ values: 'falsy' }).isIn(VALID_ENGINES),
        body('status').isIn(VALID_MODEL_STATUSES),
        body('splat_url').optional({ values: 'null' }).isString().trim().isLength({ max: 2048 }),
        body('splat_preview_url').optional({ values: 'null' }).isString().trim().isLength({ max: 2048 }),
        body('point_count').optional({ values: 'null' }).isInt({ min: 0 }).toInt(),
        body('file_size_bytes').optional({ values: 'null' }).isInt({ min: 0 }).toInt(),
        body('preview_size_bytes').optional({ values: 'null' }).isInt({ min: 0 }).toInt(),
        body('quality_psnr').optional({ values: 'null' }).isFloat({ min: 0, max: 100 }).toFloat(),
        body('gpu_seconds').optional({ values: 'null' }).isFloat({ min: 0 }).toFloat(),
        body('default_camera_json').optional({ values: 'null' }).isObject(),
        body('bounds_json').optional({ values: 'null' }).isObject(),
        body('error_message').optional({ values: 'null' }).isString().trim().isLength({ max: 2000 }),
        body('hotspot_anchors').optional().isArray({ max: 100 }),
        body('defect_anchors').optional().isArray({ max: 200 }),
    ],
    validate,
    async (req, res) => {
        const p = req.valid;

        const vRes = await pool.query(
            'SELECT id, slug, title, owner_user_id FROM vehicles_3d WHERE id = $1',
            [p.vehicle_id]
        );
        if (!vRes.rows.length) {
            return res.status(404).json({ success: false, error: 'Vehicle not found' });
        }
        const vehicle = vRes.rows[0];

        const { rows: [modelRow] } = await pool.query(
            `INSERT INTO vehicle_3d_models
                (vehicle_id, engine, status, splat_url, splat_preview_url,
                 point_count, file_size_bytes, preview_size_bytes, quality_psnr,
                 default_camera_json, bounds_json, gpu_seconds, worker_job_id, error_message)
             VALUES (
                 $1, $2, $3, $4, $5, $6, $7, $8, $9,
                 COALESCE($10::jsonb, '{
                     "position": [0.0, 1.35, 4.6],
                     "target": [0.0, 0.72, 0.0],
                     "fov": 38,
                     "minDistance": 1.6,
                     "maxDistance": 9.0,
                     "minPolarAngle": 0.26,
                     "maxPolarAngle": 1.50
                 }'::jsonb),
                 $11::jsonb, $12, $13, $14
             )
             ON CONFLICT (vehicle_id) DO UPDATE
               SET engine = COALESCE(EXCLUDED.engine, vehicle_3d_models.engine),
                   status = EXCLUDED.status,
                   splat_url = COALESCE(EXCLUDED.splat_url, vehicle_3d_models.splat_url),
                   splat_preview_url = COALESCE(EXCLUDED.splat_preview_url, vehicle_3d_models.splat_preview_url),
                   point_count = COALESCE(EXCLUDED.point_count, vehicle_3d_models.point_count),
                   file_size_bytes = COALESCE(EXCLUDED.file_size_bytes, vehicle_3d_models.file_size_bytes),
                   preview_size_bytes = COALESCE(EXCLUDED.preview_size_bytes, vehicle_3d_models.preview_size_bytes),
                   quality_psnr = COALESCE(EXCLUDED.quality_psnr, vehicle_3d_models.quality_psnr),
                   default_camera_json = COALESCE($10::jsonb, vehicle_3d_models.default_camera_json),
                   bounds_json = COALESCE(EXCLUDED.bounds_json, vehicle_3d_models.bounds_json),
                   gpu_seconds = COALESCE(EXCLUDED.gpu_seconds, vehicle_3d_models.gpu_seconds),
                   worker_job_id = COALESCE(EXCLUDED.worker_job_id, vehicle_3d_models.worker_job_id),
                   error_message = EXCLUDED.error_message,
                   updated_at = now()
             RETURNING *`,
            [
                p.vehicle_id,
                p.engine || 'gsplat_spz',
                p.status,
                p.splat_url || null,
                p.splat_preview_url || null,
                p.point_count ?? null,
                p.file_size_bytes ?? null,
                p.preview_size_bytes ?? null,
                p.quality_psnr ?? null,
                p.default_camera_json ? JSON.stringify(p.default_camera_json) : null,
                p.bounds_json ? JSON.stringify(p.bounds_json) : null,
                p.gpu_seconds ?? null,
                p.worker_job_id || null,
                p.error_message || null,
            ]
        );

        let updatedHotspots = 0;
        if (Array.isArray(p.hotspot_anchors)) {
            for (const a of p.hotspot_anchors) {
                if (a && Number.isInteger(Number(a.id)) && Number.isFinite(Number(a.world_x)) && Number.isFinite(Number(a.world_y)) && Number.isFinite(Number(a.world_z))) {
                    await pool.query(
                        `UPDATE vehicle_hotspots
                         SET world_x = $1, world_y = $2, world_z = $3
                         WHERE id = $4 AND vehicle_id = $5`,
                        [Number(a.world_x), Number(a.world_y), Number(a.world_z), Number(a.id), p.vehicle_id]
                    );
                    updatedHotspots += 1;
                }
            }
        }

        let updatedDefects = 0;
        if (Array.isArray(p.defect_anchors)) {
            for (const a of p.defect_anchors) {
                if (a && Number.isInteger(Number(a.id)) && Number.isFinite(Number(a.world_x)) && Number.isFinite(Number(a.world_y)) && Number.isFinite(Number(a.world_z))) {
                    await pool.query(
                        `UPDATE vehicle_defects
                         SET world_x = $1, world_y = $2, world_z = $3
                         WHERE id = $4 AND vehicle_id = $5`,
                        [Number(a.world_x), Number(a.world_y), Number(a.world_z), Number(a.id), p.vehicle_id]
                    );
                    updatedDefects += 1;
                }
            }
        }

        if (p.job_id && (p.status === 'ready' || p.status === 'failed')) {
            await pool.query(
                `UPDATE processing_stage_logs
                 SET status = $1,
                     output_json = $2::jsonb,
                     error_message = $3,
                     updated_at = now()
                 WHERE job_id = $4 AND stage_name = 'gaussian_splat_3d'`,
                [
                    p.status === 'ready' ? 'completed' : 'degraded',
                    JSON.stringify({
                        engine: modelRow.engine,
                        splat_url: modelRow.splat_url,
                        quality_psnr: modelRow.quality_psnr,
                        file_size_bytes: modelRow.file_size_bytes,
                        hotspot_anchors_updated: updatedHotspots,
                        defect_anchors_updated: updatedDefects,
                    }),
                    p.error_message || null,
                    p.job_id,
                ]
            );
        }

        if (p.status === 'ready' && vehicle.owner_user_id) {
            await notify(
                vehicle.owner_user_id,
                'model_3d_ready',
                'True Free-Orbit 3D Model Ready!',
                `${vehicle.title} has been upgraded to full interactive 3D Gaussian Splatting while preserving the fast 360° fallback.`,
                `/car/${vehicle.slug}`
            );
        }

        await audit(null, `ai_worker.3d_${p.status}`, 'vehicle_3d', p.vehicle_id, {
            worker_job_id: p.worker_job_id || null,
            file_size_bytes: p.file_size_bytes ?? null,
            quality_psnr: p.quality_psnr ?? null,
            hotspot_anchors_updated: updatedHotspots,
            defect_anchors_updated: updatedDefects,
        });

        return res.json({
            success: true,
            vehicle_id: p.vehicle_id,
            model_3d: modelRow,
            updated: { hotspot_anchors: updatedHotspots, defect_anchors: updatedDefects },
        });
    }
);

module.exports = router;
