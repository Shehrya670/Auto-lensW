import React, { useMemo, useRef, useState } from 'react';
import { FaCube, FaSyncAlt } from 'react-icons/fa';
import ExteriorSpinner from './ExteriorSpinner';
import GaussianSplatViewer from './GaussianSplatViewer';
import { detect3DCapability } from './detect3DCapability';

/**
 * AutoLens Dual-Engine 3D Orchestrator (Phase 10C)
 *
 * - Always opens cleanly on the AI-Enhanced 360° Digital Spin when 3DGS is unavailable,
 *   still rendering, or the device lacks WebGL2/GPU headroom (< 2s instant first paint).
 * - Automatically offers (and upgrades to) Front-Line True Free-Orbit 3D Gaussian
 *   Splatting (.spz) whenever model3d.available === true and capability check passes.
 * - Preserves exact azimuth angle when switching between 3D Free Orbit and 360° Spin.
 * - Silently falls back to 360° Spin on sustained low FPS or WebGL context loss.
 */
function Dual3DStage({
    model3d = null,
    frames = [],
    hotspots = [],
    activeHotspot = null,
    onSelectHotspot,
    defects = [],
    showDefects = false,
    activeDefect = null,
    onSelectDefect,
    controlledFrameIndex = null,
    onManualInteract,
    onTelemetry,
    vehicleTitle = 'Vehicle',
}) {
    const cap = useMemo(() => detect3DCapability(), []);
    const canUse3D = Boolean(model3d?.available && cap.supported);
    const [mode, setMode] = useState(canUse3D ? '3d' : 'spin');
    const [fallbackReason, setFallbackReason] = useState(null);
    const sharedAngleRef = useRef(0);

    const controlledAngleDeg = useMemo(() => {
        if (controlledFrameIndex === null || controlledFrameIndex === undefined || !frames.length) return null;
        const idx = ((controlledFrameIndex % frames.length) + frames.length) % frames.length;
        return Number(frames[idx]?.angle_deg || 0);
    }, [controlledFrameIndex, frames]);

    const handleSwitchMode = (nextMode) => {
        if (nextMode === mode) return;
        setMode(nextMode);
        if (onTelemetry) onTelemetry('mode_3d_toggle');
    };

    const handle3DReady = () => {
        if (onTelemetry) onTelemetry('mode_3d_loaded');
    };

    const handle3DFallback = (reason) => {
        setFallbackReason(reason || 'runtime_error');
        setMode('spin');
        if (onTelemetry) onTelemetry('mode_3d_fallback');
    };

    return (
        <div className="dual-3d-stage">
            {model3d?.available && (
                <div className="dual-engine-switcher" role="group" aria-label="3D rendering engine">
                    <button
                        type="button"
                        className={`dual-engine-pill${mode === '3d' ? ' active' : ''}`}
                        onClick={() => handleSwitchMode('3d')}
                        disabled={!cap.supported || Boolean(fallbackReason)}
                        aria-pressed={mode === '3d'}
                    >
                        <FaCube aria-hidden="true" /> Free-Orbit 3D
                    </button>
                    <button
                        type="button"
                        className={`dual-engine-pill${mode === 'spin' ? ' active' : ''}`}
                        onClick={() => handleSwitchMode('spin')}
                        aria-pressed={mode === 'spin'}
                    >
                        <FaSyncAlt aria-hidden="true" /> Fast 360° Spin
                    </button>
                    {fallbackReason && (
                        <span className="dual-engine-note" role="status">
                            Switched to fast 360° mode for smoother playback on this device.
                        </span>
                    )}
                </div>
            )}

            {mode === '3d' && canUse3D && !fallbackReason ? (
                <GaussianSplatViewer
                    model3d={model3d}
                    hotspots={hotspots}
                    activeHotspot={activeHotspot}
                    onSelectHotspot={onSelectHotspot}
                    defects={defects}
                    showDefects={showDefects}
                    activeDefect={activeDefect}
                    onSelectDefect={onSelectDefect}
                    initialAngleDeg={sharedAngleRef.current}
                    controlledAngleDeg={controlledAngleDeg}
                    onAngleChange={(deg) => { sharedAngleRef.current = deg; }}
                    onManualInteract={onManualInteract}
                    onReady={handle3DReady}
                    onFallback={handle3DFallback}
                    vehicleTitle={vehicleTitle}
                />
            ) : (
                <ExteriorSpinner
                    frames={frames}
                    hotspots={hotspots}
                    activeHotspot={activeHotspot}
                    onSelectHotspot={onSelectHotspot}
                    defects={defects}
                    showDefects={showDefects}
                    activeDefect={activeDefect}
                    onSelectDefect={onSelectDefect}
                    controlledFrameIndex={controlledFrameIndex}
                    initialAngleDeg={sharedAngleRef.current}
                    onAngleChange={(deg) => { sharedAngleRef.current = deg; }}
                    onManualInteract={onManualInteract}
                    vehicleTitle={vehicleTitle}
                />
            )}
        </div>
    );
}

export default Dual3DStage;
