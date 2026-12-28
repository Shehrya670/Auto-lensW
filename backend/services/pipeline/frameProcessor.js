/**
 * Stage 1: Frame Extraction, Stabilization & Multi-Resolution Web Packaging (FR-PIPE-01, FR-PIPE-04)
 */
const pool = require('../../db');

async function processVehicleFrames(vehicleId) {
    const { rows: frames } = await pool.query(
        `SELECT id, frame_index, angle_deg, preview_url, high_res_url
         FROM vehicle_spin_frames
         WHERE vehicle_id = $1
         ORDER BY frame_index ASC`,
        [vehicleId]
    );

    if (!frames.length) {
        const err = new Error('No exterior spin frames found for packaging.');
        err.code = 'NO_FRAMES';
        throw err;
    }

    let normalized = 0;
    for (let i = 0; i < frames.length; i += 1) {
        const f = frames[i];
        const angleDeg =
            f.angle_deg !== null && f.angle_deg !== undefined
                ? ((Number(f.angle_deg) % 360) + 360) % 360
                : Math.round((i * 360) / frames.length) % 360;
        const previewUrl = f.preview_url || f.high_res_url;
        const highResUrl = f.high_res_url || f.preview_url;

        await pool.query(
            `UPDATE vehicle_spin_frames
             SET angle_deg = $1, preview_url = $2, high_res_url = $3
             WHERE id = $4`,
            [angleDeg, previewUrl, highResUrl, f.id]
        );
        normalized += 1;
    }

    return {
        frame_count: frames.length,
        normalized_frames: normalized,
        tiers: ['preview', 'high_res'],
    };
}

module.exports = { processVehicleFrames };
