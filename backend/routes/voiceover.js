/**
 * AutoLens Bilingual Voiceover Endpoints — mounted at /api/vehicles (FR-VO-01 – FR-VO-04)
 *
 *   GET  /api/vehicles/:id/voiceover             retrieve Urdu & English voiceovers + remaining quota
 *   POST /api/vehicles/:id/voiceover/regenerate  regenerate with highlight priorities (max 3 per listing)
 */
const express = require('express');
const { body, param } = require('express-validator');
const pool = require('../db');
const { authMiddleware } = require('../middleware/auth');
const { audit } = require('../middleware/dealer');
const { validate } = require('../middleware/validate');
const {
    ALLOWED_PRIORITIES,
    MAX_REGENERATIONS,
    generateBilingualVoiceovers,
} = require('../services/voiceoverService');

const router = express.Router();
router.use(authMiddleware);

async function loadOwnedVehicle(req, res, vehicleId) {
    const isAdmin = req.user.user_type === 'admin';
    const { rows } = await pool.query(
        isAdmin
            ? 'SELECT id, owner_user_id FROM vehicles_3d WHERE id = $1'
            : 'SELECT id, owner_user_id FROM vehicles_3d WHERE id = $1 AND owner_user_id = $2',
        isAdmin ? [vehicleId] : [vehicleId, req.user.id]
    );
    if (!rows.length) {
        res.status(404).json({ success: false, error: 'Vehicle not found' });
        return null;
    }
    return rows[0];
}

router.get(
    '/:id/voiceover',
    [param('id').isInt({ min: 1 }).toInt()],
    validate,
    async (req, res) => {
        const vehicle = await loadOwnedVehicle(req, res, req.valid.id);
        if (!vehicle) return undefined;

        const { rows } = await pool.query(
            `SELECT language, script_text, audio_url, captions_vtt, camera_cues,
                    duration_sec, highlight_priorities, regeneration_count, provider, status, updated_at
             FROM vehicle_voiceovers
             WHERE vehicle_id = $1`,
            [vehicle.id]
        );

        const byLang = {};
        let used = 0;
        for (const r of rows) {
            byLang[r.language] = r;
            if (Number(r.regeneration_count || 0) > used) used = Number(r.regeneration_count);
        }

        return res.json({
            success: true,
            vehicle_id: vehicle.id,
            regeneration_count: used,
            remaining_regenerations: Math.max(0, MAX_REGENERATIONS - used),
            voiceovers: byLang,
        });
    }
);

router.post(
    '/:id/voiceover/regenerate',
    [
        param('id').isInt({ min: 1 }).toInt(),
        body('priorities')
            .optional()
            .isArray({ max: 5 })
            .withMessage('priorities must be an array of highlight section keys'),
    ],
    validate,
    async (req, res) => {
        const vehicle = await loadOwnedVehicle(req, res, req.valid.id);
        if (!vehicle) return undefined;

        // FR-VO-04: Block free-text unverified script claims
        if (req.body.custom_script !== undefined || req.body.script_text !== undefined) {
            return res.status(400).json({
                success: false,
                code: 'FREE_TEXT_SCRIPT_NOT_ALLOWED',
                error: 'Voiceover scripts are generated strictly from verified vehicle metadata. Choose highlight priorities instead.',
            });
        }

        const priorities = req.valid.priorities || [];
        const invalid = priorities.filter((p) => !ALLOWED_PRIORITIES.includes(p));
        if (invalid.length > 0) {
            return res.status(400).json({
                success: false,
                error: `Unsupported highlight priorities: ${invalid.join(', ')}. Allowed: ${ALLOWED_PRIORITIES.join(', ')}.`,
            });
        }

        const existingRes = await pool.query(
            'SELECT COALESCE(MAX(regeneration_count), 0)::int AS max_regen FROM vehicle_voiceovers WHERE vehicle_id = $1',
            [vehicle.id]
        );
        const currentRegen = existingRes.rows[0]?.max_regen || 0;
        if (currentRegen >= MAX_REGENERATIONS) {
            return res.status(409).json({
                success: false,
                code: 'VOICEOVER_REGEN_LIMIT_REACHED',
                error: `Voiceover regeneration limit reached (maximum ${MAX_REGENERATIONS} regenerations per listing).`,
            });
        }

        const generated = await generateBilingualVoiceovers(vehicle.id, {
            priorities,
            isRegeneration: true,
        });

        await audit(req.user.id, 'voiceover.regenerated', 'vehicle_3d', vehicle.id, {
            priorities,
            regeneration_number: currentRegen + 1,
        });

        return res.json({
            success: true,
            vehicle_id: vehicle.id,
            regeneration_count: currentRegen + 1,
            remaining_regenerations: Math.max(0, MAX_REGENERATIONS - (currentRegen + 1)),
            voiceovers: generated.voiceovers,
        });
    }
);

module.exports = router;
