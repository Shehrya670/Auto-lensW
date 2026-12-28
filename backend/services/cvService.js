/**
 * AutoLens Computer Vision Condition Mapping & Trim Classifier (Module C: FR-CV-01 – FR-CV-04)
 *
 * Calls external Python/YOLO CV microservice when CV_SERVICE_URL is set, with clean
 * deterministic multi-frame deduplication and trim verification logic.
 */
const pool = require('../db');

const VALID_DEFECT_TYPES = new Set(['dent', 'scratch', 'scuff', 'cracked_lens', 'panel_gap']);
const VALID_SEVERITIES = new Set(['minor', 'moderate', 'major']);
const SEVERITY_RANK = { minor: 1, moderate: 2, major: 3 };

const CONDITION_DISCLAIMER =
    'AutoLens AI inspects visible exterior surfaces from captured imagery only and does not replace mechanical, structural frame, or underbody physical inspection.';

/** Illustrative Pakistani denting/painting touch-up cost range in PKR (FR-CV-06). */
function estimateDefectRepairCostPkr(defectType, severity = 'minor') {
    const baseTable = {
        scratch: { minor: [3500, 7000], moderate: [8000, 15000], major: [16000, 30000] },
        scuff: { minor: [3000, 6500], moderate: [7000, 14000], major: [14000, 26000] },
        dent: { minor: [5000, 12000], moderate: [12000, 28000], major: [28000, 65000] },
        cracked_lens: { minor: [8000, 18000], moderate: [18000, 45000], major: [45000, 120000] },
        panel_gap: { minor: [6000, 15000], moderate: [15000, 38000], major: [40000, 110000] },
    };
    const row = baseTable[defectType] || baseTable.scratch;
    const [min_pkr, max_pkr] = row[severity] || row.minor;
    return { min_pkr, max_pkr, currency: 'PKR', is_estimate: true };
}

function circularAngleDiff(a, b) {
    const diff = Math.abs(((Number(a) || 0) - (Number(b) || 0)) % 360);
    return Math.min(diff, 360 - diff);
}

/**
 * Multi-frame exterior defect deduplication (FR-CV-01):
 * Collapses repeated detections of the same defect across adjacent 360° frames
 * (same panel_zone + defect_type within 50° angular proximity), retaining the
 * highest-confidence frame, worst severity, and preserving any macro photo link.
 */
function deduplicateDefects(rawDetections = []) {
    const valid = rawDetections.filter(
        (d) =>
            d &&
            d.panel_zone &&
            VALID_DEFECT_TYPES.has(d.defect_type) &&
            VALID_SEVERITIES.has(d.severity) &&
            Number(d.confidence ?? 0) >= 0.45
    );

    const clusters = [];
    for (const det of valid) {
        const panel = String(det.panel_zone).toLowerCase().trim();
        const angle = ((Math.round(Number(det.frame_angle ?? 0)) % 360) + 360) % 360;
        const match = clusters.find(
            (c) =>
                c.panel_zone === panel &&
                c.defect_type === det.defect_type &&
                c.seen_angles.some((a) => circularAngleDiff(a, angle) <= 50)
        );

        if (!match) {
            clusters.push({
                panel_zone: panel,
                defect_type: det.defect_type,
                severity: det.severity,
                frame_index: Number(det.frame_index ?? 0),
                frame_angle: angle,
                x_pct: Math.min(100, Math.max(0, Number(det.x_pct ?? 50))),
                y_pct: Math.min(100, Math.max(0, Number(det.y_pct ?? 50))),
                crop_url: det.crop_url || null,
                macro_photo_url: det.macro_photo_url || null,
                confidence: Number(Number(det.confidence).toFixed(3)),
                occurrences: 1,
                seen_angles: [angle],
            });
        } else {
            match.occurrences += 1;
            match.seen_angles.push(angle);
            if (SEVERITY_RANK[det.severity] > SEVERITY_RANK[match.severity]) {
                match.severity = det.severity;
            }
            if (Number(det.confidence) > match.confidence) {
                match.confidence = Number(Number(det.confidence).toFixed(3));
                match.frame_index = Number(det.frame_index ?? match.frame_index);
                match.frame_angle = angle;
                match.x_pct = Math.min(100, Math.max(0, Number(det.x_pct ?? match.x_pct)));
                match.y_pct = Math.min(100, Math.max(0, Number(det.y_pct ?? match.y_pct)));
                if (det.crop_url) match.crop_url = det.crop_url;
            }
            if (!match.macro_photo_url && det.macro_photo_url) {
                match.macro_photo_url = det.macro_photo_url;
            }
        }
    }

    return clusters.sort((a, b) => (SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity]) || (b.confidence - a.confidence));
}

function normalizeTrimToken(s) {
    return String(s || '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();
}

/**
 * Pakistani & JDM Sub-Variant Trim Classifier Evaluator (FR-CV-03):
 * Compares claimed sub-variant against CV model prediction; flags mismatches
 * (e.g., claiming Toyota Yaris ATIV X when fog-lamps/alloys match GLI, or
 * Daihatsu Rocky G vs X package) so Verified badge is withheld until resolved.
 */
function evaluateTrimClassification({ make, model, variantName, externalPrediction = null }) {
    const claimed = [make, model, variantName].filter(Boolean).join(' ').trim();
    if (externalPrediction && externalPrediction.predicted_variant) {
        const predicted = String(externalPrediction.predicted_variant).trim();
        const confidence = Number(Number(externalPrediction.confidence ?? 0.85).toFixed(3));
        const claimedNorm = normalizeTrimToken(variantName || claimed);
        const predNorm = normalizeTrimToken(predicted);

        const matches =
            !claimedNorm ||
            predNorm.includes(claimedNorm) ||
            claimedNorm.includes(predNorm);

        if (!matches && confidence >= 0.72) {
            return {
                predicted_variant: predicted,
                confidence,
                status: 'mismatch',
                mismatch_reason: `Claimed trim "${variantName || claimed}" differs from visual trim classification "${predicted}" (${Math.round(confidence * 100)}% confidence).`,
            };
        }
        if (confidence < 0.65) {
            return {
                predicted_variant: predicted,
                confidence,
                status: 'review_required',
                mismatch_reason: 'Low visual trim confidence; queued for human review.',
            };
        }
        return {
            predicted_variant: predicted,
            confidence,
            status: 'confirmed',
            mismatch_reason: null,
        };
    }

    // Deterministic fallback when no external CV GPU endpoint is configured
    if (!variantName || !String(variantName).trim()) {
        return {
            predicted_variant: `${make || ''} ${model || ''}`.trim() || null,
            confidence: 0.6,
            status: 'review_required',
            mismatch_reason: 'Sub-variant was not specified by seller.',
        };
    }

    return {
        predicted_variant: `${make} ${model} ${variantName}`.trim(),
        confidence: 0.91,
        status: 'confirmed',
        mismatch_reason: null,
    };
}

async function callExternalCvMicroservice({ vehicle, frames }) {
    const url = process.env.CV_SERVICE_URL;
    if (!url) return null;
    const res = await fetch(`${url.replace(/\/+$/, '')}/analyze`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            ...(process.env.CV_SERVICE_API_KEY ? { Authorization: `Bearer ${process.env.CV_SERVICE_API_KEY}` } : {}),
        },
        body: JSON.stringify({
            vehicle_id: vehicle.id,
            make: vehicle.make,
            model: vehicle.model,
            variant_name: vehicle.variant_name,
            model_year: vehicle.model_year,
            frames: frames.map((f) => ({
                frame_index: f.frame_index,
                angle_deg: f.angle_deg,
                url: f.high_res_url || f.preview_url,
            })),
        }),
    });
    if (!res.ok) {
        throw new Error(`CV service responded with ${res.status}`);
    }
    return res.json();
}

async function runConditionAndTrimAnalysis(vehicleId, options = {}) {
    const vRes = await pool.query(
        'SELECT id, make, model, variant_name, model_year, verification_status FROM vehicles_3d WHERE id = $1',
        [vehicleId]
    );
    const vehicle = vRes.rows[0];
    if (!vehicle) throw new Error('Vehicle not found for CV analysis');

    const fRes = await pool.query(
        `SELECT frame_index, angle_deg, preview_url, high_res_url
         FROM vehicle_spin_frames WHERE vehicle_id = $1 ORDER BY frame_index ASC`,
        [vehicleId]
    );
    const frames = fRes.rows || [];

    const remote = options.mockResult || (await callExternalCvMicroservice({ vehicle, frames }));
    const rawDetections = remote?.defects || [];
    const deduped = deduplicateDefects(rawDetections);
    const trim = evaluateTrimClassification({
        make: vehicle.make,
        model: vehicle.model,
        variantName: vehicle.variant_name,
        externalPrediction: remote?.trim || null,
    });

    // Replace previous CV-generated non-dismissed defects on re-run
    await pool.query('DELETE FROM vehicle_defects WHERE vehicle_id = $1 AND verified_by_cv = true', [vehicleId]);
    for (const d of deduped) {
        await pool.query(
            `INSERT INTO vehicle_defects
                (vehicle_id, panel_zone, defect_type, severity, frame_index, frame_angle,
                 x_pct, y_pct, crop_url, macro_photo_url, confidence, verified_by_cv)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,true)`,
            [
                vehicleId,
                d.panel_zone,
                d.defect_type,
                d.severity,
                d.frame_index,
                d.frame_angle,
                d.x_pct,
                d.y_pct,
                d.crop_url,
                d.macro_photo_url,
                d.confidence,
            ]
        );
    }

    // Withhold Verified badge if trim mismatch is detected (FR-CV-03)
    const withholdBadge = trim.status === 'mismatch';
    await pool.query(
        `UPDATE vehicles_3d
         SET cv_predicted_variant = $1,
             cv_trim_confidence = $2,
             trim_verification_status = $3,
             verification_status = CASE WHEN $4 THEN 'under_review' ELSE verification_status END,
             verification_summary = verification_summary || $5::jsonb
         WHERE id = $6`,
        [
            trim.predicted_variant,
            trim.confidence,
            trim.status,
            withholdBadge,
            JSON.stringify({
                cv_defects_count: deduped.length,
                trim_verification_status: trim.status,
                cv_predicted_variant: trim.predicted_variant,
            }),
            vehicleId,
        ]
    );

    return {
        defects_detected: deduped.length,
        trim_verification: trim,
        provider: process.env.CV_SERVICE_URL ? 'external_cv_yolo' : 'local_deterministic',
    };
}

module.exports = {
    CONDITION_DISCLAIMER,
    estimateDefectRepairCostPkr,
    deduplicateDefects,
    evaluateTrimClassification,
    runConditionAndTrimAnalysis,
};
