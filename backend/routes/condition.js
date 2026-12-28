/**
 * AutoLens Tamper-Proof CV Condition Mapping Endpoints — mounted at /api/vehicles
 * Covers FR-CV-01 through FR-CV-04 & UC-05:
 *
 *   GET    /api/vehicles/:id/defects                      list active CV defects & trim status
 *   DELETE /api/vehicles/:id/defects/:defectId            STRICTLY 403 for sellers/dealers (tamper-proof)
 *   PUT    /api/vehicles/:id/defects/:defectId/note       add/update attributed Seller Note
 *   POST   /api/vehicles/:id/defects/:defectId/dispute    escalate suspected false positive to Admin Queue
 */
const express = require('express');
const { body, param } = require('express-validator');
const pool = require('../db');
const { authMiddleware } = require('../middleware/auth');
const { audit } = require('../middleware/dealer');
const { validate } = require('../middleware/validate');
const { CONDITION_DISCLAIMER } = require('../services/cvService');

const router = express.Router();
router.use(authMiddleware);

async function loadOwnedVehicle(req, res, vehicleId) {
    const isAdmin = req.user.user_type === 'admin';
    const { rows } = await pool.query(
        isAdmin
            ? 'SELECT id, owner_user_id, cv_predicted_variant, cv_trim_confidence, trim_verification_status FROM vehicles_3d WHERE id = $1'
            : 'SELECT id, owner_user_id, cv_predicted_variant, cv_trim_confidence, trim_verification_status FROM vehicles_3d WHERE id = $1 AND owner_user_id = $2',
        isAdmin ? [vehicleId] : [vehicleId, req.user.id]
    );
    if (!rows.length) {
        res.status(404).json({ success: false, error: 'Vehicle not found' });
        return null;
    }
    return rows[0];
}

router.get(
    '/:id/defects',
    [param('id').isInt({ min: 1 }).toInt()],
    validate,
    async (req, res) => {
        const vehicle = await loadOwnedVehicle(req, res, req.valid.id);
        if (!vehicle) return undefined;

        const { rows: defects } = await pool.query(
            `SELECT d.*,
                    (SELECT status FROM defect_disputes dd
                     WHERE dd.defect_id = d.id ORDER BY dd.created_at DESC LIMIT 1) AS dispute_status
             FROM vehicle_defects d
             WHERE d.vehicle_id = $1 AND d.is_dismissed = false
             ORDER BY d.id ASC`,
            [vehicle.id]
        );

        return res.json({
            success: true,
            vehicle_id: vehicle.id,
            trim_verification: {
                status: vehicle.trim_verification_status || 'pending',
                predicted_variant: vehicle.cv_predicted_variant || null,
                confidence: vehicle.cv_trim_confidence !== null && vehicle.cv_trim_confidence !== undefined
                    ? Number(vehicle.cv_trim_confidence)
                    : null,
            },
            disclaimer: CONDITION_DISCLAIMER,
            defects: defects.map((d) => ({
                ...d,
                x_pct: Number(d.x_pct),
                y_pct: Number(d.y_pct),
                confidence: Number(d.confidence),
            })),
        });
    }
);

// FR-CV-04: Sellers and dealers CANNOT delete AI-detected exterior defects.
router.delete(
    '/:id/defects/:defectId',
    [param('id').isInt({ min: 1 }).toInt(), param('defectId').isInt({ min: 1 }).toInt()],
    validate,
    async (req, res) => {
        if (req.user.user_type !== 'admin') {
            return res.status(403).json({
                success: false,
                code: 'TAMPER_PROOF_DEFECT',
                error: 'AI-detected exterior defects cannot be deleted by sellers. Add a Seller Note or submit a dispute for Admin review.',
            });
        }
        const { rows } = await pool.query(
            'UPDATE vehicle_defects SET is_dismissed = true WHERE id = $1 AND vehicle_id = $2 RETURNING id',
            [req.valid.defectId, req.valid.id]
        );
        if (!rows.length) {
            return res.status(404).json({ success: false, error: 'Defect not found' });
        }
        await audit(req.user.id, 'cv_defect.dismissed_by_admin', 'vehicle_3d', req.valid.id, { defect_id: req.valid.defectId });
        return res.json({ success: true });
    }
);

router.put(
    '/:id/defects/:defectId/note',
    [
        param('id').isInt({ min: 1 }).toInt(),
        param('defectId').isInt({ min: 1 }).toInt(),
        body('seller_note').isString().trim().isLength({ min: 2, max: 500 }).withMessage('Seller note must be 2–500 characters'),
    ],
    validate,
    async (req, res) => {
        const vehicle = await loadOwnedVehicle(req, res, req.valid.id);
        if (!vehicle) return undefined;

        const { rows } = await pool.query(
            `UPDATE vehicle_defects
             SET seller_note = $1, seller_note_updated_at = now()
             WHERE id = $2 AND vehicle_id = $3 AND is_dismissed = false
             RETURNING *`,
            [req.valid.seller_note, req.valid.defectId, vehicle.id]
        );
        if (!rows.length) {
            return res.status(404).json({ success: false, error: 'Defect not found' });
        }
        await audit(req.user.id, 'cv_defect.seller_note_added', 'vehicle_3d', vehicle.id, { defect_id: req.valid.defectId });
        return res.json({
            success: true,
            defect: {
                ...rows[0],
                x_pct: Number(rows[0].x_pct),
                y_pct: Number(rows[0].y_pct),
                confidence: Number(rows[0].confidence),
            },
        });
    }
);

router.post(
    '/:id/defects/:defectId/dispute',
    [
        param('id').isInt({ min: 1 }).toInt(),
        param('defectId').isInt({ min: 1 }).toInt(),
        body('reason').isString().trim().isLength({ min: 10, max: 1000 }).withMessage('Dispute reason must be at least 10 characters'),
    ],
    validate,
    async (req, res) => {
        const vehicle = await loadOwnedVehicle(req, res, req.valid.id);
        if (!vehicle) return undefined;

        const defRes = await pool.query(
            'SELECT id FROM vehicle_defects WHERE id = $1 AND vehicle_id = $2 AND is_dismissed = false',
            [req.valid.defectId, vehicle.id]
        );
        if (!defRes.rows.length) {
            return res.status(404).json({ success: false, error: 'Defect not found' });
        }

        const openRes = await pool.query(
            `SELECT id FROM defect_disputes WHERE defect_id = $1 AND status = 'open' LIMIT 1`,
            [req.valid.defectId]
        );
        if (openRes.rows.length) {
            return res.status(409).json({
                success: false,
                error: 'An open dispute already exists for this defect.',
            });
        }

        const { rows: [dispute] } = await pool.query(
            `INSERT INTO defect_disputes (defect_id, vehicle_id, seller_user_id, reason, status)
             VALUES ($1, $2, $3, $4, 'open')
             RETURNING *`,
            [req.valid.defectId, vehicle.id, req.user.id, req.valid.reason]
        );

        await audit(req.user.id, 'cv_defect.dispute_opened', 'vehicle_3d', vehicle.id, {
            defect_id: req.valid.defectId,
            dispute_id: dispute.id,
        });

        return res.status(201).json({ success: true, dispute });
    }
);

module.exports = router;
