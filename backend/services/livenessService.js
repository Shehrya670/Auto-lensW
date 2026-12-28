/**
 * AutoLens Capture Liveness & Anti-Spoofing Validator (FR-CAP-08, FR-CAP-09)
 *
 * Pure, deterministic checks on resumable capture session chunks & device telemetry:
 *  - Rejects gallery imports / pre-saved files when scan_mode === 'verified_live'
 *  - Validates monotonic frame timestamps & walkaround continuity
 *  - Verifies minimum 360° angular coverage and gyroscope continuity
 *  - Audits presence of required Key Proof Shots (odometer, engine bay, trunk, tire tread)
 *  - Provides SHA-256 chunk checksum validation
 */
const crypto = require('crypto');

const REQUIRED_PROOF_SHOTS = ['odometer', 'engine_bay', 'trunk_spare', 'tire_tread'];
const MIN_VERIFIED_EXTERIOR_FRAMES = 8;
const MIN_ANGULAR_COVERAGE_DEG = 270;
const MIN_GYRO_CONTINUITY_SCORE = 0.65;

function sha256Hex(input) {
    return crypto.createHash('sha256').update(input).digest('hex');
}

function verifyChunkChecksum(payload, expectedHex) {
    if (!expectedHex || typeof expectedHex !== 'string') return false;
    const normalized = expectedHex.trim().toLowerCase();
    if (!/^[a-f0-9]{64}$/.test(normalized)) return false;
    if (payload === undefined || payload === null) return true; // URL-referenced external chunk
    const buf = Buffer.isBuffer(payload) ? payload : Buffer.from(String(payload), 'utf8');
    const actual = sha256Hex(buf);
    return crypto.timingSafeEqual(Buffer.from(actual, 'hex'), Buffer.from(normalized, 'hex'));
}

function computeAngularCoverage(angles) {
    if (!angles.length) return 0;
    const unique = [...new Set(angles.map((a) => ((Math.round(Number(a)) % 360) + 360) % 360))].sort((a, b) => a - b);
    if (unique.length === 1) return 0;
    let maxGap = 0;
    for (let i = 0; i < unique.length; i += 1) {
        const curr = unique[i];
        const next = i + 1 < unique.length ? unique[i + 1] : unique[0] + 360;
        const gap = next - curr;
        if (gap > maxGap) maxGap = gap;
    }
    return Math.max(0, 360 - maxGap);
}

function validateCaptureLiveness({ scanMode = 'verified_live', manifest = {}, chunks = [] }) {
    const isVerifiedMode = scanMode === 'verified_live';
    const hardRejectReasons = [];
    const flagReasons = [];

    const exteriorChunks = chunks.filter((c) => c.asset_kind === 'exterior_frame');
    const proofChunks = chunks.filter((c) => c.asset_kind === 'proof_shot' || c.asset_kind === 'flaw_macro');
    const interiorChunks = chunks.filter((c) => c.asset_kind === 'interior_panorama');
    const documentChunks = chunks.filter((c) => c.asset_kind === 'document');

    // 1. Camera-only / anti-gallery check (FR-CAP-08)
    const galleryChunk = chunks.find(
        (c) => c.asset_meta && (c.asset_meta.source === 'gallery' || c.asset_meta.camera_only === false)
    );
    if (manifest.gallery_import_detected === true || manifest.camera_only === false || galleryChunk) {
        if (isVerifiedMode) {
            hardRejectReasons.push({
                code: 'GALLERY_UPLOAD_BLOCKED',
                message: 'Verified AutoLens scans require live in-app camera capture; gallery or pre-saved photos are not accepted.',
            });
        } else {
            flagReasons.push({
                code: 'NON_LIVE_CAPTURE',
                message: 'Listing includes non-live gallery assets and is ineligible for the AutoLens Verified badge.',
            });
        }
    }

    // 2. Minimum exterior frames & 360° angular coverage
    const angles = exteriorChunks
        .map((c) => c.asset_meta?.angle_deg)
        .filter((a) => a !== undefined && a !== null && !Number.isNaN(Number(a)));
    const angularCoverageDeg = computeAngularCoverage(angles);

    if (exteriorChunks.length === 0) {
        hardRejectReasons.push({
            code: 'NO_EXTERIOR_FRAMES',
            message: 'At least one exterior 360° frame is required to build a showroom.',
        });
    } else if (isVerifiedMode && exteriorChunks.length < MIN_VERIFIED_EXTERIOR_FRAMES) {
        hardRejectReasons.push({
            code: 'INSUFFICIENT_EXTERIOR_FRAMES',
            message: `Verified 360° walkarounds require at least ${MIN_VERIFIED_EXTERIOR_FRAMES} exterior frames (received ${exteriorChunks.length}).`,
        });
    }

    if (isVerifiedMode && exteriorChunks.length >= MIN_VERIFIED_EXTERIOR_FRAMES && angularCoverageDeg < MIN_ANGULAR_COVERAGE_DEG) {
        flagReasons.push({
            code: 'INCOMPLETE_360_COVERAGE',
            message: `Exterior angular sweep covered ${angularCoverageDeg}° (minimum recommended ${MIN_ANGULAR_COVERAGE_DEG}°).`,
        });
    }

    // 3. Monotonic frame timestamp continuity
    const timestamps = exteriorChunks
        .map((c) => c.asset_meta?.captured_at)
        .filter(Boolean)
        .map((t) => new Date(t).getTime())
        .filter((ms) => !Number.isNaN(ms));

    let durationSec = null;
    if (timestamps.length >= 2) {
        let nonMonotonic = false;
        for (let i = 1; i < timestamps.length; i += 1) {
            if (timestamps[i] < timestamps[i - 1]) {
                nonMonotonic = true;
                break;
            }
        }
        durationSec = Math.round((Math.max(...timestamps) - Math.min(...timestamps)) / 1000);
        if (nonMonotonic) {
            if (isVerifiedMode) {
                hardRejectReasons.push({
                    code: 'BROKEN_TIMESTAMP_SEQUENCE',
                    message: 'Exterior walkaround frame timestamps are out of order, suggesting stitched or replayed media.',
                });
            } else {
                flagReasons.push({
                    code: 'NON_MONOTONIC_TIMESTAMPS',
                    message: 'Exterior frame timestamps are not strictly sequential.',
                });
            }
        } else if (isVerifiedMode && durationSec < 5) {
            flagReasons.push({
                code: 'SUSPICIOUSLY_FAST_WALKAROUND',
                message: `Walkaround completed in ${durationSec}s; routed for anti-spoofing review.`,
            });
        }
    }

    // 4. Gyroscope continuity score
    const gyroScore =
        manifest.gyro_continuity_score !== undefined && manifest.gyro_continuity_score !== null
            ? Number(manifest.gyro_continuity_score)
            : null;
    if (isVerifiedMode && gyroScore !== null && !Number.isNaN(gyroScore) && gyroScore < MIN_GYRO_CONTINUITY_SCORE) {
        if (gyroScore < 0.3) {
            hardRejectReasons.push({
                code: 'SPOOFED_MOTION_CONTINUITY',
                message: 'Device gyroscope continuity failed liveness verification (possible screen replay or static photo sweep).',
            });
        } else {
            flagReasons.push({
                code: 'LOW_GYRO_CONTINUITY',
                message: `Gyroscope continuity score (${gyroScore.toFixed(2)}) is below threshold (${MIN_GYRO_CONTINUITY_SCORE}).`,
            });
        }
    }

    // 5. Key Proof Shots audit (FR-CAP-09)
    const capturedProofTypes = [
        ...new Set(
            proofChunks
                .map((c) => c.asset_meta?.proof_type)
                .filter(Boolean)
                .map((p) => String(p).toLowerCase())
        ),
    ];
    const missingProofShots = REQUIRED_PROOF_SHOTS.filter((p) => !capturedProofTypes.includes(p));
    if (isVerifiedMode && missingProofShots.length > 0) {
        flagReasons.push({
            code: 'MISSING_PROOF_SHOTS',
            message: `Missing recommended key proof shots: ${missingProofShots.join(', ')}.`,
        });
    }

    // 6. Motion blur warnings
    const blurryFrames = exteriorChunks.filter(
        (c) => c.asset_meta?.blur_score !== undefined && Number(c.asset_meta.blur_score) < 0.35
    ).length;
    if (blurryFrames > Math.ceil(exteriorChunks.length * 0.25) && exteriorChunks.length > 0) {
        flagReasons.push({
            code: 'HIGH_MOTION_BLUR',
            message: `${blurryFrames} of ${exteriorChunks.length} exterior frames showed elevated motion blur.`,
        });
    }

    let status = 'passed';
    if (hardRejectReasons.length > 0) status = 'rejected';
    else if (flagReasons.length > 0) status = 'flagged';

    return {
        passed: status !== 'rejected',
        status,
        reasons: [...hardRejectReasons, ...flagReasons],
        metrics: {
            scan_mode: scanMode,
            exterior_count: exteriorChunks.length,
            interior_count: interiorChunks.length,
            proof_shots_captured: capturedProofTypes,
            missing_proof_shots: missingProofShots,
            documents_captured: documentChunks.length,
            angular_coverage_deg: angularCoverageDeg,
            gyro_continuity_score: gyroScore,
            duration_sec: durationSec,
            blurry_frames: blurryFrames,
        },
    };
}

module.exports = {
    REQUIRED_PROOF_SHOTS,
    MIN_VERIFIED_EXTERIOR_FRAMES,
    MIN_ANGULAR_COVERAGE_DEG,
    MIN_GYRO_CONTINUITY_SCORE,
    sha256Hex,
    verifyChunkChecksum,
    computeAngularCoverage,
    validateCaptureLiveness,
};
