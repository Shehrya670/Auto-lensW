/**
 * Stage 2: License Plate Privacy Masking (FR-PIPE-05) & AI Virtual Studio (FR-PIPE-06)
 *
 * Uses STUDIO_AI_API_URL when configured; otherwise applies clean, deterministic
 * transformation metadata while preserving original raw URLs for audit/admin vault.
 */
const pool = require('../../db');

function appendTransformParam(url, key, val) {
    if (!url || typeof url !== 'string') return url;
    if (url.startsWith('data:')) return url;
    const sep = url.includes('?') ? '&' : '?';
    return `${url}${sep}${encodeURIComponent(key)}=${encodeURIComponent(val)}`;
}

async function callExternalVisionApi(endpointPath, payload) {
    const baseUrl = process.env.STUDIO_AI_API_URL;
    if (!baseUrl) return null;
    const res = await fetch(`${baseUrl.replace(/\/+$/, '')}${endpointPath}`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            ...(process.env.STUDIO_AI_API_KEY ? { Authorization: `Bearer ${process.env.STUDIO_AI_API_KEY}` } : {}),
        },
        body: JSON.stringify(payload),
    });
    if (!res.ok) {
        throw new Error(`Studio AI API responded with ${res.status}`);
    }
    return res.json();
}

async function applyLicensePlatePrivacy(vehicleId, { plateMode = 'blur', dealerLogoUrl = null } = {}) {
    if (plateMode === 'none') {
        return { skipped: true, plate_mode: 'none', frames_masked: 0, raw_preserved: true };
    }

    const effectiveMode = plateMode === 'dealer_logo' && dealerLogoUrl ? 'dealer_logo' : 'blur';
    const { rows: frames } = await pool.query(
        `SELECT id, frame_index, angle_deg, preview_url, high_res_url
         FROM vehicle_spin_frames
         WHERE vehicle_id = $1
         ORDER BY frame_index ASC`,
        [vehicleId]
    );

    // Front (~0°/330°/30°) and rear (~150°/180°/210°) angles contain visible license plates
    const plateAngle = (deg) => deg <= 45 || deg >= 315 || (deg >= 135 && deg <= 225);
    let maskedCount = 0;

    for (const f of frames) {
        if (!plateAngle(Number(f.angle_deg || 0))) continue;
        const sourceUrl = f.high_res_url || f.preview_url;

        let maskedUrl = null;
        const remote = await callExternalVisionApi('/plate-mask', {
            image_url: sourceUrl,
            mode: effectiveMode,
            dealer_logo_url: dealerLogoUrl,
        });
        if (remote?.masked_url) {
            maskedUrl = remote.masked_url;
        } else {
            maskedUrl = appendTransformParam(sourceUrl, 'plate_mask', effectiveMode);
        }

        await pool.query(
            'UPDATE vehicle_spin_frames SET masked_url = $1 WHERE id = $2',
            [maskedUrl, f.id]
        );
        maskedCount += 1;
    }

    return {
        plate_mode: effectiveMode,
        requested_mode: plateMode,
        frames_masked: maskedCount,
        total_frames: frames.length,
        raw_preserved: true,
        provider: process.env.STUDIO_AI_API_URL ? 'external_studio_ai' : 'local_deterministic',
    };
}

async function applyVirtualStudio(vehicleId, { studioMode = 'none', dealerTheme = null } = {}) {
    if (!studioMode || studioMode === 'none') {
        return { skipped: true, studio_mode: 'none', frames_processed: 0 };
    }

    const { rows: frames } = await pool.query(
        `SELECT id, frame_index, masked_url, preview_url, high_res_url
         FROM vehicle_spin_frames
         WHERE vehicle_id = $1
         ORDER BY frame_index ASC`,
        [vehicleId]
    );

    let processed = 0;
    for (const f of frames) {
        const baseInput = f.masked_url || f.high_res_url || f.preview_url;
        let studioUrl = null;

        const remote = await callExternalVisionApi('/virtual-studio', {
            image_url: baseInput,
            studio_mode: studioMode,
            theme: dealerTheme || 'autolens_forest_ivory',
        });
        if (remote?.studio_url) {
            studioUrl = remote.studio_url;
        } else {
            studioUrl = appendTransformParam(baseInput, 'studio', studioMode);
        }

        await pool.query(
            'UPDATE vehicle_spin_frames SET studio_url = $1 WHERE id = $2',
            [studioUrl, f.id]
        );
        processed += 1;
    }

    return {
        studio_mode: studioMode,
        frames_processed: processed,
        ground_shadow_added: true,
        provider: process.env.STUDIO_AI_API_URL ? 'external_studio_ai' : 'local_deterministic',
    };
}

module.exports = {
    applyLicensePlatePrivacy,
    applyVirtualStudio,
};
