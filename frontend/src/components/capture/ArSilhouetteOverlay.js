import React from 'react';

const SILHOUETTE_PATHS = {
    sedan: 'M90 225 L145 150 L285 142 L370 198 L415 215 L415 245 L75 245 Z',
    hatchback: 'M105 225 L148 145 L295 145 L350 205 L395 220 L395 245 L90 245 Z',
    suv: 'M85 225 L120 130 L325 130 L380 185 L418 205 L418 248 L75 248 Z',
    crossover: 'M90 225 L135 138 L310 138 L372 192 L412 212 L412 246 L80 246 Z',
    kei: 'M120 225 L145 132 L325 132 L352 195 L375 215 L375 246 L112 246 Z',
    pickup: 'M80 225 L110 140 L255 140 L265 188 L415 190 L415 246 L72 246 Z',
    van: 'M92 225 L115 125 L345 125 L395 190 L405 246 L85 246 Z',
};

/**
 * AR Framing Silhouette + Horizon Tilt (±5°) + Lighting + 360° Progress Ring (FR-CAP-02, FR-CAP-03)
 */
function ArSilhouetteOverlay({
    bodyType = 'sedan',
    tiltDeg = 0,
    lightingOk = true,
    blurWarning = false,
    capturedAngles = [],
    targetCount = 12,
    currentAngleDeg = 0,
}) {
    const path = SILHOUETTE_PATHS[bodyType] || SILHOUETTE_PATHS.sedan;
    const isLevel = Math.abs(tiltDeg) <= 5;
    const pct = Math.min(100, Math.round((capturedAngles.length / Math.max(1, targetCount)) * 100));

    return (
        <div className="ar-overlay" aria-label="AR silhouette guidance overlay">
            <div className="ar-hud-top">
                <span className={`ar-pill ${isLevel ? 'ar-pill-ok' : 'ar-pill-warn'}`}>
                    Horizon: {tiltDeg >= 0 ? `+${tiltDeg.toFixed(1)}°` : `${tiltDeg.toFixed(1)}°`} {isLevel ? '(Level)' : '(Tilt phone level)'}
                </span>
                <span className={`ar-pill ${lightingOk ? 'ar-pill-ok' : 'ar-pill-warn'}`}>
                    {lightingOk ? 'Lighting: Good' : 'Lighting: Low light'}
                </span>
                <span className="ar-pill ar-pill-neutral">
                    360° Ring: {pct}% ({capturedAngles.length}/{targetCount})
                </span>
            </div>

            {blurWarning && (
                <div className="ar-blur-banner" role="alert">
                    Motion blur detected — hold steady and step slowly around the car.
                </div>
            )}

            <svg viewBox="0 0 490 300" className="ar-silhouette-svg" aria-hidden="true">
                {/* Horizon reference line */}
                <line
                    x1="30"
                    y1="252"
                    x2="460"
                    y2="252"
                    stroke={isLevel ? '#C5E8B7' : '#F59E0B'}
                    strokeWidth="2"
                    strokeDasharray="6 6"
                    opacity="0.85"
                />
                {/* Vehicle body silhouette */}
                <path
                    d={path}
                    fill="rgba(197, 232, 183, 0.08)"
                    stroke="#C5E8B7"
                    strokeWidth="3"
                    strokeDasharray="10 6"
                    strokeLinejoin="round"
                />
                <circle cx="155" cy="245" r="26" fill="none" stroke="#C5E8B7" strokeWidth="3" />
                <circle cx="345" cy="245" r="26" fill="none" stroke="#C5E8B7" strokeWidth="3" />
            </svg>

            <div className="ar-hud-bottom">
                <span>Align {bodyType} inside guide • Target angle: <strong>{currentAngleDeg}°</strong></span>
            </div>
        </div>
    );
}

export default ArSilhouetteOverlay;
