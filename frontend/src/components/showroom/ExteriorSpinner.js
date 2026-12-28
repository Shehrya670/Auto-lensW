import React, { useEffect, useRef, useState } from 'react';
import {
    FaSearchPlus, FaSearchMinus, FaRedo, FaPlay, FaPause,
    FaShieldAlt, FaStar, FaTimes, FaChevronLeft, FaChevronRight, FaExclamationTriangle,
} from 'react-icons/fa';

function frameDistance(a, b, total) {
    if (!total) return 0;
    const diff = Math.abs(a - b) % total;
    return Math.min(diff, total - diff);
}

function findNearestFrameIndex(frames, angleDeg) {
    if (!frames.length) return 0;
    const target = ((Number(angleDeg) % 360) + 360) % 360;
    let bestIdx = 0;
    let bestDiff = 361;
    for (let i = 0; i < frames.length; i += 1) {
        const a = ((Number(frames[i].angle_deg || 0) % 360) + 360) % 360;
        const diff = Math.min(Math.abs(a - target), 360 - Math.abs(a - target));
        if (diff < bestDiff) {
            bestDiff = diff;
            bestIdx = i;
        }
    }
    return bestIdx;
}

function ExteriorSpinner({
    frames = [],
    hotspots = [],
    activeHotspot = null,
    onSelectHotspot,
    defects = [],
    showDefects = false,
    activeDefect = null,
    onSelectDefect,
    controlledFrameIndex = null,
    initialAngleDeg = null,
    onAngleChange,
    onManualInteract,
    vehicleTitle = 'Vehicle',
}) {
    const total = frames.length;
    const [frameIdx, setFrameIdx] = useState(() => (
        initialAngleDeg !== null && initialAngleDeg !== undefined && frames.length > 0
            ? findNearestFrameIndex(frames, initialAngleDeg)
            : 0
    ));
    const [zoom, setZoom] = useState(1);
    const [pan, setPan] = useState({ x: 0, y: 0 });
    const [autoSpin, setAutoSpin] = useState(false);
    const [dragging, setDragging] = useState(false);

    const dragRef = useRef({
        active: false,
        startX: 0,
        startY: 0,
        startFrame: 0,
        startPanX: 0,
        startPanY: 0,
        lastX: 0,
        lastTime: 0,
        velocity: 0,
    });
    const pointersRef = useRef(new Map());
    const pinchRef = useRef({ active: false, startDist: 0, startZoom: 1 });
    const inertiaRafRef = useRef(null);
    const lastTapRef = useRef(0);
    const onAngleChangeRef = useRef(onAngleChange);
    onAngleChangeRef.current = onAngleChange;

    // Report current angle whenever frameIdx updates
    useEffect(() => {
        if (frames[frameIdx] && onAngleChangeRef.current) {
            onAngleChangeRef.current(Number(frames[frameIdx].angle_deg || 0));
        }
    }, [frameIdx, frames]);

    // Jump smoothly to the selected hotspot's target angle.
    useEffect(() => {
        if (activeHotspot && total > 0) {
            setAutoSpin(false);
            setFrameIdx(((activeHotspot.frame_index % total) + total) % total);
        }
    }, [activeHotspot, total]);

    // Jump smoothly to an AI defect pin's angle.
    useEffect(() => {
        if (activeDefect && total > 0) {
            setAutoSpin(false);
            setFrameIdx(((activeDefect.frame_index % total) + total) % total);
        }
    }, [activeDefect, total]);

    // Synchronized camera cue from Bilingual Voiceover Auto-Tour (Phase 5).
    useEffect(() => {
        if (controlledFrameIndex !== null && controlledFrameIndex !== undefined && total > 0) {
            setAutoSpin(false);
            setFrameIdx(((controlledFrameIndex % total) + total) % total);
        }
    }, [controlledFrameIndex, total]);

    // Optional auto-spin timer
    useEffect(() => {
        if (!autoSpin || total <= 1) return undefined;
        const timer = setInterval(() => {
            setFrameIdx((prev) => (prev + 1) % total);
        }, 320);
        return () => clearInterval(timer);
    }, [autoSpin, total]);

    useEffect(() => () => {
        if (inertiaRafRef.current) cancelAnimationFrame(inertiaRafRef.current);
    }, []);

    const stopInertia = () => {
        if (inertiaRafRef.current) {
            cancelAnimationFrame(inertiaRafRef.current);
            inertiaRafRef.current = null;
        }
    };

    const stepFrame = (delta) => {
        if (total <= 1) return;
        stopInertia();
        setAutoSpin(false);
        if (onManualInteract) onManualInteract();
        setFrameIdx((prev) => ((prev + delta) % total + total) % total);
    };

    const clampPan = (x, y, z) => {
        const limit = Math.max(0, (z - 1) * 160);
        return {
            x: Math.max(-limit, Math.min(limit, x)),
            y: Math.max(-limit, Math.min(limit, y)),
        };
    };

    const handleZoom = (nextZoom) => {
        const clamped = Math.min(4, Math.max(1, Math.round(nextZoom * 10) / 10));
        setZoom(clamped);
        if (clamped === 1) setPan({ x: 0, y: 0 });
        else setPan((prev) => clampPan(prev.x, prev.y, clamped));
    };

    const onWheel = (e) => {
        if (!frames.length) return;
        e.preventDefault();
        if (onManualInteract) onManualInteract();
        const delta = e.deltaY < 0 ? 0.35 : -0.35;
        handleZoom(zoom + delta);
    };

    const onPointerDown = (e) => {
        if (e.target.closest('button')) return;
        stopInertia();
        setAutoSpin(false);
        if (onManualInteract) onManualInteract();

        pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

        // Double-tap / double-click zoom toggle (1x <-> 2.5x)
        const now = Date.now();
        if (pointersRef.current.size === 1) {
            if (now - lastTapRef.current < 300) {
                handleZoom(zoom > 1.2 ? 1 : 2.5);
                lastTapRef.current = 0;
            } else {
                lastTapRef.current = now;
            }
        }

        // Two-finger pinch start
        if (pointersRef.current.size === 2) {
            const pts = [...pointersRef.current.values()];
            pinchRef.current = {
                active: true,
                startDist: Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1,
                startZoom: zoom,
            };
            dragRef.current.active = false;
            setDragging(false);
            return;
        }

        setDragging(true);
        dragRef.current = {
            active: true,
            startX: e.clientX,
            startY: e.clientY,
            startFrame: frameIdx,
            startPanX: pan.x,
            startPanY: pan.y,
            lastX: e.clientX,
            lastTime: now,
            velocity: 0,
        };
        if (e.currentTarget.setPointerCapture) {
            try { e.currentTarget.setPointerCapture(e.pointerId); } catch {}
        }
    };

    const onPointerMove = (e) => {
        if (pointersRef.current.has(e.pointerId)) {
            pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        }

        // Pinch-to-zoom active
        if (pinchRef.current.active && pointersRef.current.size === 2) {
            const pts = [...pointersRef.current.values()];
            const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
            const scale = dist / pinchRef.current.startDist;
            handleZoom(pinchRef.current.startZoom * scale);
            return;
        }

        if (!dragRef.current.active) return;
        const dx = e.clientX - dragRef.current.startX;
        const dy = e.clientY - dragRef.current.startY;
        const now = Date.now();
        const dt = Math.max(8, now - dragRef.current.lastTime);
        dragRef.current.velocity = (e.clientX - dragRef.current.lastX) / dt;
        dragRef.current.lastX = e.clientX;
        dragRef.current.lastTime = now;

        if (zoom > 1) {
            setPan(clampPan(dragRef.current.startPanX + dx, dragRef.current.startPanY + dy, zoom));
            return;
        }
        if (total > 1) {
            const stepPx = 26;
            const steps = Math.trunc(dx / stepPx);
            const next = ((dragRef.current.startFrame + steps) % total + total) % total;
            if (next !== frameIdx) setFrameIdx(next);
        }
    };

    const onPointerUp = (e) => {
        if (e?.pointerId !== undefined) pointersRef.current.delete(e.pointerId);
        if (pointersRef.current.size < 2) pinchRef.current.active = false;

        const wasDragging = dragRef.current.active;
        const releaseVel = dragRef.current.velocity;
        dragRef.current.active = false;
        setDragging(false);

        // Smooth angular momentum coast on fast flick (1x spin mode only)
        if (wasDragging && zoom === 1 && total > 1 && Math.abs(releaseVel) > 0.35 && typeof requestAnimationFrame !== 'undefined') {
            let v = releaseVel;
            let accum = 0;
            const step = () => {
                accum += v * 16;
                if (Math.abs(accum) >= 26) {
                    const delta = Math.trunc(accum / 26);
                    accum -= delta * 26;
                    setFrameIdx((prev) => ((prev + delta) % total + total) % total);
                }
                v *= 0.88;
                if (Math.abs(v) > 0.08) {
                    inertiaRafRef.current = requestAnimationFrame(step);
                } else {
                    inertiaRafRef.current = null;
                }
            };
            inertiaRafRef.current = requestAnimationFrame(step);
        }
    };

    const onKeyDown = (e) => {
        if (e.key === 'ArrowRight') { e.preventDefault(); stepFrame(1); }
        if (e.key === 'ArrowLeft') { e.preventDefault(); stepFrame(-1); }
        if (e.key === '+' || e.key === '=') { e.preventDefault(); handleZoom(zoom + 0.5); }
        if (e.key === '-') { e.preventDefault(); handleZoom(zoom - 0.5); }
    };

    const currentFrame = frames[frameIdx] || null;
    const imgSrc = currentFrame
        ? (zoom > 1 ? currentFrame.high_res_url : currentFrame.display_url)
        : null;

    const visibleHotspots = hotspots.filter((h) => {
        if (total <= 1) return true;
        return frameDistance(h.frame_index % total, frameIdx, total) <= 1;
    });

    const visibleDefects = showDefects
        ? defects.filter((d) => {
              if (total <= 1) return true;
              return frameDistance((d.frame_index || 0) % total, frameIdx, total) <= 1;
          })
        : [];

    return (
        <div className="spinner-stage">
            <div
                className={`spinner-viewport${dragging ? ' dragging' : ''}`}
                role="region"
                aria-label={`${vehicleTitle} 360 degree exterior viewer`}
                tabIndex={0}
                onKeyDown={onKeyDown}
                onWheel={onWheel}
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={onPointerUp}
            >
                {imgSrc ? (
                    <div
                        className="spinner-media-layer"
                        style={{
                            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                        }}
                    >
                        <img
                            src={imgSrc}
                            alt={`${vehicleTitle} exterior at ${currentFrame.angle_deg}°`}
                            draggable={false}
                            className="spinner-frame-img"
                        />

                        {visibleHotspots.map((h) => {
                            const isActive = activeHotspot?.id === h.id;
                            const isProof = h.hotspot_type === 'proof_shot';
                            return (
                                <button
                                    key={h.id}
                                    type="button"
                                    className={`hotspot-pin${isProof ? ' proof' : ' feature'}${isActive ? ' active' : ''}`}
                                    style={{ left: `${h.x_pct}%`, top: `${h.y_pct}%` }}
                                    onClick={() => onSelectHotspot(isActive ? null : h)}
                                    aria-label={`${isProof ? 'Proof shot' : 'Feature'}: ${h.title}`}
                                    aria-pressed={isActive}
                                >
                                    {isProof ? <FaShieldAlt aria-hidden="true" /> : <FaStar aria-hidden="true" />}
                                </button>
                            );
                        })}

                        {visibleDefects.map((d) => {
                            const isActive = activeDefect?.id === d.id;
                            return (
                                <button
                                    key={`defect-${d.id}`}
                                    type="button"
                                    className={`defect-pin severity-${d.severity}${isActive ? ' active' : ''}`}
                                    style={{ left: `${d.x_pct}%`, top: `${d.y_pct}%` }}
                                    onClick={() => onSelectDefect && onSelectDefect(isActive ? null : d)}
                                    aria-label={`Exterior defect (${d.severity}): ${d.panel_zone} ${d.defect_type}`}
                                    aria-pressed={isActive}
                                >
                                    <FaExclamationTriangle aria-hidden="true" />
                                </button>
                            );
                        })}
                    </div>
                ) : (
                    <div className="spinner-empty">360° exterior frames are preparing…</div>
                )}

                <div className="spinner-hud-top">
                    <span className="spinner-pill">
                        360° Exterior · {currentFrame ? `${currentFrame.angle_deg}°` : '0°'}
                        {total > 1 ? ` (${frameIdx + 1}/${total})` : ''}
                    </span>
                    {currentFrame?.has_plate_mask && <span className="spinner-pill accent">Plate Masked</span>}
                    {currentFrame?.has_studio_bg && <span className="spinner-pill accent">Studio View</span>}
                </div>

                {activeHotspot && (
                    <div className="hotspot-popover" role="dialog" aria-label={activeHotspot.title}>
                        <div className="hotspot-popover-head">
                            <span className={`badge ${activeHotspot.hotspot_type === 'proof_shot' ? 'badge-forest' : 'badge-pistachio'}`}>
                                {activeHotspot.hotspot_type === 'proof_shot' ? 'Key Proof Shot' : 'Feature'}
                            </span>
                            <button
                                type="button"
                                className="icon-close-btn"
                                aria-label="Close hotspot details"
                                onClick={() => onSelectHotspot(null)}
                            >
                                <FaTimes aria-hidden="true" />
                            </button>
                        </div>
                        <h4>{activeHotspot.title}</h4>
                        {activeHotspot.description && <p>{activeHotspot.description}</p>}
                        {activeHotspot.closeup_url && (
                            <img src={activeHotspot.closeup_url} alt={activeHotspot.title} className="hotspot-closeup" />
                        )}
                    </div>
                )}

                <div className="spinner-controls">
                    <div className="spinner-btn-group">
                        <button type="button" className="btn btn-outline btn-sm" onClick={() => stepFrame(-1)} aria-label="Rotate left" disabled={total <= 1}>
                            <FaChevronLeft aria-hidden="true" />
                        </button>
                        <button type="button" className="btn btn-outline btn-sm" onClick={() => setAutoSpin((s) => !s)} aria-label={autoSpin ? 'Pause 360 spin' : 'Auto-spin 360'} disabled={total <= 1}>
                            {autoSpin ? <FaPause aria-hidden="true" /> : <FaPlay aria-hidden="true" />}
                        </button>
                        <button type="button" className="btn btn-outline btn-sm" onClick={() => stepFrame(1)} aria-label="Rotate right" disabled={total <= 1}>
                            <FaChevronRight aria-hidden="true" />
                        </button>
                    </div>

                    <span className="spinner-hint">
                        {zoom > 1 ? `Zoom ${zoom.toFixed(1)}x · Drag to pan` : 'Drag to rotate 360° · Pinch/scroll to zoom'}
                    </span>

                    <div className="spinner-btn-group">
                        <button type="button" className="btn btn-outline btn-sm" onClick={() => handleZoom(zoom - 0.5)} disabled={zoom <= 1} aria-label="Zoom out">
                            <FaSearchMinus aria-hidden="true" />
                        </button>
                        <button type="button" className="btn btn-outline btn-sm" onClick={() => handleZoom(zoom + 0.5)} disabled={zoom >= 4} aria-label="Zoom in">
                            <FaSearchPlus aria-hidden="true" />
                        </button>
                        {zoom > 1 && (
                            <button type="button" className="btn btn-outline btn-sm" onClick={() => handleZoom(1)} aria-label="Reset zoom">
                                <FaRedo aria-hidden="true" />
                            </button>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
}

export default ExteriorSpinner;
