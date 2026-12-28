/**
 * AutoLens Processing Status & Retry Endpoints — mounted at /api/vehicles
 *
 *   GET  /api/vehicles/:id/processing        latest AI processing job & per-stage breakdown
 *   POST /api/vehicles/:id/processing/retry  re-trigger processing pipeline for an owned vehicle
 */
const express = require('express');
const { body, param } = require('express-validator');
const pool = require('../db');
const { authMiddleware } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const { enqueueProcessingJob, getLatestJobStatus } = require('../services/pipeline/pipelineOrchestrator');

const router = express.Router();
router.use(authMiddleware);

async function loadVehicleForProcessing(req, res, vehicleId) {
    const isAdmin = req.user.user_type === 'admin';
    const { rows } = await pool.query(
        isAdmin
            ? 'SELECT id, slug, owner_user_id, dealer_id, status FROM vehicles_3d WHERE id = $1'
            : 'SELECT id, slug, owner_user_id, dealer_id, status FROM vehicles_3d WHERE id = $1 AND owner_user_id = $2',
        isAdmin ? [vehicleId] : [vehicleId, req.user.id]
    );
    if (!rows.length) {
        res.status(404).json({ success: false, error: 'Vehicle not found' });
        return null;
    }
    return rows[0];
}

router.get(
    '/:id/processing',
    [param('id').isInt({ min: 1 }).toInt()],
    validate,
    async (req, res) => {
        const vehicle = await loadVehicleForProcessing(req, res, req.valid.id);
        if (!vehicle) return undefined;

        const job = await getLatestJobStatus(vehicle.id);
        return res.json({
            success: true,
            vehicle_id: vehicle.id,
            vehicle_slug: vehicle.slug,
            vehicle_status: vehicle.status,
            job,
        });
    }
);

router.post(
    '/:id/processing/retry',
    [
        param('id').isInt({ min: 1 }).toInt(),
        body('studio_mode').optional().isIn(['none', 'studio_clean', 'dealer_branded']),
        body('plate_mode').optional().isIn(['blur', 'dealer_logo', 'none']),
    ],
    validate,
    async (req, res) => {
        const vehicle = await loadVehicleForProcessing(req, res, req.valid.id);
        if (!vehicle) return undefined;

        const job = await enqueueProcessingJob(vehicle.id, {
            userId: req.user.id,
            studioMode: req.valid.studio_mode || 'none',
            plateMode: req.valid.plate_mode || (vehicle.dealer_id ? 'dealer_logo' : 'blur'),
        });

        return res.status(202).json({
            success: true,
            vehicle_id: vehicle.id,
            vehicle_slug: vehicle.slug,
            job,
        });
    }
);

module.exports = router;
