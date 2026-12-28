import React, { useEffect, useRef, useState } from 'react';
import {
    FaSearchPlus, FaSearchMinus, FaRedo, FaShieldAlt, FaStar,
    FaExclamationTriangle, FaTimes, FaCube,
} from 'react-icons/fa';

const DEFAULT_CAMERA = {
    position: [0.0, 1.35, 4.6],
    target: [0.0, 0.72, 0.0],
    fov: 38,
    minDistance: 1.6,
    maxDistance: 9.0,
    minPolarAngle: 0.26,
    maxPolarAngle: 1.5,
};

function normalizeCameraConfig(cfg) {
    return {
        position: Array.isArray(cfg?.position) && cfg.position.length === 3 ? cfg.position : DEFAULT_CAMERA.position,
        target: Array.isArray(cfg?.target) && cfg.target.length === 3 ? cfg.target : DEFAULT_CAMERA.target,
        fov: Number(cfg?.fov) || DEFAULT_CAMERA.fov,
        minDistance: Number(cfg?.minDistance) || DEFAULT_CAMERA.minDistance,
        maxDistance: Number(cfg?.maxDistance) || DEFAULT_CAMERA.maxDistance,
        minPolarAngle: Number(cfg?.minPolarAngle) || DEFAULT_CAMERA.minPolarAngle,
        maxPolarAngle: Number(cfg?.maxPolarAngle) || DEFAULT_CAMERA.maxPolarAngle,
    };
}

/**
 * Front-Line True Free-Orbit 3D Gaussian Splatting Viewer (Three.js + Spark 2.5 .spz).
 *
 * Interaction Features:
 *  - 1-finger touch / left-mouse drag: damped horizontal (0-360°) & vertical free orbit
 *  - 2-finger pinch / mouse scroll wheel / +/- buttons: smooth zoom in & out
 *  - Double-tap / double-click: zoom in/out toggle toward vehicle
 *  - 3D world-space projected Feature Hotspots & AI Defect pins
 *  - Smooth camera fly-to on Voiceover / pin selection (yields immediately on manual drag)
 *  - FPS watchdog (< 18 FPS sustained) & webglcontextlost auto-fallback to 360° Spin
 */
function GaussianSplatViewer({
    model3d,
    hotspots = [],
    activeHotspot = null,
    onSelectHotspot,
    defects = [],
    showDefects = false,
    activeDefect = null,
    onSelectDefect,
    initialAngleDeg = 0,
    controlledAngleDeg = null,
    onAngleChange,
    onManualInteract,
    onReady,
    onFallback,
    vehicleTitle = 'Vehicle',
}) {
    const hostRef = useRef(null);
    const controlsRef = useRef(null);
    const cameraRef = useRef(null);
    const defaultCfgRef = useRef(normalizeCameraConfig(model3d?.default_camera));
    const tweenRef = useRef(null);
    const onFallbackRef = useRef(onFallback);
    const onReadyRef = useRef(onReady);
    const onAngleChangeRef = useRef(onAngleChange);
    const onManualInteractRef = useRef(onManualInteract);

    onFallbackRef.current = onFallback;
    onReadyRef.current = onReady;
    onAngleChangeRef.current = onAngleChange;
    onManualInteractRef.current = onManualInteract;

    const [loadState, setLoadState] = useState({ stage: 'initializing', progress: 0, lod: 'preview' });
    const [projectedPins, setProjectedPins] = useState({ hotspots: [], defects: [] });
    const [zoomPct, setZoomPct] = useState(100);

    const hotspotsRef = useRef(hotspots);
    const defectsRef = useRef(defects);
    const showDefectsRef = useRef(showDefects);
    hotspotsRef.current = hotspots;
    defectsRef.current = defects;
    showDefectsRef.current = showDefects;

    const flyToAngle = (angleDeg, distanceOverride = null) => {
        const cam = cameraRef.current;
        const controls = controlsRef.current;
        if (!cam || !controls) return;
        const cfg = defaultCfgRef.current;
        const target = controls.target.clone();
        const rad = (Number(angleDeg || 0) * Math.PI) / 180;
        const curDist = cam.position.distanceTo(target);
        const dist = distanceOverride !== null
            ? Math.min(cfg.maxDistance, Math.max(cfg.minDistance, distanceOverride))
            : Math.min(cfg.maxDistance, Math.max(cfg.minDistance, curDist));
        const polar = 1.24;
        const endPos = [
            target.x + dist * Math.sin(polar) * Math.sin(rad),
            target.y + dist * Math.cos(polar),
            target.z + dist * Math.sin(polar) * Math.cos(rad),
        ];
        tweenRef.current = {
            start: performance.now(),
            duration: 650,
            fromPos: [cam.position.x, cam.position.y, cam.position.z],
            toPos: endPos,
            fromTarget: [controls.target.x, controls.target.y, controls.target.z],
            toTarget: [cfg.target[0], cfg.target[1], cfg.target[2]],
        };
    };

    const flyToWorldPos = (worldPos) => {
        const cam = cameraRef.current;
        const controls = controlsRef.current;
        if (!cam || !controls || !worldPos) return;
        const cfg = defaultCfgRef.current;
        const dirLen = Math.hypot(worldPos.x, worldPos.z) || 1;
        const nx = worldPos.x / dirLen;
        const nz = worldPos.z / dirLen;
        const dist = Math.max(cfg.minDistance + 0.6, Math.min(3.2, cfg.maxDistance));
        tweenRef.current = {
            start: performance.now(),
            duration: 700,
            fromPos: [cam.position.x, cam.position.y, cam.position.z],
            toPos: [nx * dist, Math.max(0.85, worldPos.y + 0.55), nz * dist],
            fromTarget: [controls.target.x, controls.target.y, controls.target.z],
            toTarget: [worldPos.x, worldPos.y, worldPos.z],
        };
    };

    const adjustZoom = (factor) => {
        const cam = cameraRef.current;
        const controls = controlsRef.current;
        if (!cam || !controls) return;
        tweenRef.current = null;
        if (onManualInteractRef.current) onManualInteractRef.current();
        const cfg = defaultCfgRef.current;
        const offset = cam.position.clone().sub(controls.target);
        const curLen = offset.length() || cfg.minDistance;
        const nextLen = Math.min(cfg.maxDistance, Math.max(cfg.minDistance, curLen * factor));
        offset.setLength(nextLen);
        cam.position.copy(controls.target).add(offset);
        controls.update();
    };

    const resetView = () => {
        const cfg = defaultCfgRef.current;
        const cam = cameraRef.current;
        const controls = controlsRef.current;
        if (!cam || !controls) return;
        tweenRef.current = {
            start: performance.now(),
            duration: 550,
            fromPos: [cam.position.x, cam.position.y, cam.position.z],
            toPos: [...cfg.position],
            fromTarget: [controls.target.x, controls.target.y, controls.target.z],
            toTarget: [...cfg.target],
        };
    };

    // Fly to active hotspot / defect or controlled voiceover cue angle
    useEffect(() => {
        if (activeHotspot?.world_pos) flyToWorldPos(activeHotspot.world_pos);
    }, [activeHotspot]);

    useEffect(() => {
        if (activeDefect?.world_pos) flyToWorldPos(activeDefect.world_pos);
    }, [activeDefect]);

    useEffect(() => {
        if (controlledAngleDeg !== null && controlledAngleDeg !== undefined) {
            flyToAngle(controlledAngleDeg);
        }
    }, [controlledAngleDeg]);

    useEffect(() => {
        const container = hostRef.current;
        const splatUrl = model3d?.splat_url || model3d?.splat_preview_url;
        if (!container || !splatUrl) return undefined;

        let disposed = false;
        let rafId = null;
        let renderer = null;
        let sparkRenderer = null;
        let activeMesh = null;
        let controls = null;
        let resizeObserver = null;
        let handleContextLost = null;
        let handleDblClick = null;

        async function boot() {
            try {
                const [THREE, { OrbitControls }, { SparkRenderer, SplatMesh }] = await Promise.all([
                    import('three'),
                    import('three/examples/jsm/controls/OrbitControls.js'),
                    import('@sparkjsdev/spark'),
                ]);
                if (disposed || !container) return;

                const cfg = defaultCfgRef.current;
                const width = Math.max(1, container.clientWidth || 640);
                const height = Math.max(1, container.clientHeight || 400);

                const scene = new THREE.Scene();
                scene.background = new THREE.Color('#eef2ea');

                const camera = new THREE.PerspectiveCamera(cfg.fov, width / height, 0.08, 120);
                const startRad = (Number(initialAngleDeg || 0) * Math.PI) / 180;
                const startDist = Math.hypot(
                    cfg.position[0] - cfg.target[0],
                    cfg.position[1] - cfg.target[1],
                    cfg.position[2] - cfg.target[2]
                ) || 4.6;
                camera.position.set(
                    cfg.target[0] + startDist * Math.sin(1.24) * Math.sin(startRad),
                    cfg.position[1],
                    cfg.target[2] + startDist * Math.sin(1.24) * Math.cos(startRad)
                );
                cameraRef.current = camera;

                // Spark 2.5 recommends antialias: false for best Gaussian Splatting FPS
                renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
                renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
                renderer.setSize(width, height);
                renderer.domElement.className = 'splat-canvas';
                container.innerHTML = '';
                container.appendChild(renderer.domElement);

                handleContextLost = (e) => {
                    e.preventDefault();
                    if (!disposed && onFallbackRef.current) onFallbackRef.current('context_lost');
                };
                renderer.domElement.addEventListener('webglcontextlost', handleContextLost, false);

                sparkRenderer = new SparkRenderer({ renderer });
                scene.add(sparkRenderer);

                controls = new OrbitControls(camera, renderer.domElement);
                controls.target.set(cfg.target[0], cfg.target[1], cfg.target[2]);
                controls.enableDamping = true;
                controls.dampingFactor = 0.08;
                controls.enableZoom = true;
                controls.zoomSpeed = 0.9;
                controls.enablePan = true;
                controls.minDistance = cfg.minDistance;
                controls.maxDistance = cfg.maxDistance;
                controls.minPolarAngle = cfg.minPolarAngle;
                controls.maxPolarAngle = cfg.maxPolarAngle;
                controls.update();
                controlsRef.current = controls;

                controls.addEventListener('start', () => {
                    tweenRef.current = null;
                    if (onManualInteractRef.current) onManualInteractRef.current();
                });

                handleDblClick = () => {
                    const cur = camera.position.distanceTo(controls.target);
                    const defaultDist = Math.hypot(
                        cfg.position[0] - cfg.target[0],
                        cfg.position[1] - cfg.target[1],
                        cfg.position[2] - cfg.target[2]
                    ) || 4.6;
                    const targetDist = cur > defaultDist * 0.7 ? Math.max(cfg.minDistance + 0.3, defaultDist * 0.5) : defaultDist;
                    adjustZoom(targetDist / Math.max(0.1, cur));
                };
                renderer.domElement.addEventListener('dblclick', handleDblClick);

                const previewUrl = model3d?.splat_preview_url || splatUrl;
                setLoadState({ stage: 'loading', progress: 15, lod: previewUrl !== splatUrl ? 'preview' : 'full' });

                const mesh = new SplatMesh({
                    url: previewUrl,
                    onProgress: (ev) => {
                        if (disposed || !ev || !ev.total) return;
                        const pct = Math.min(95, Math.max(15, Math.round((ev.loaded / ev.total) * 100)));
                        setLoadState((prev) => ({ ...prev, progress: pct }));
                    },
                });
                activeMesh = mesh;
                scene.add(mesh);

                await mesh.initialized;
                if (disposed) {
                    mesh.dispose();
                    return;
                }

                setLoadState({ stage: 'ready', progress: 100, lod: previewUrl !== splatUrl ? 'preview' : 'full' });
                if (onReadyRef.current) onReadyRef.current({ lod: previewUrl !== splatUrl ? 'preview' : 'full' });

                // Progressive upgrade to full-detail .spz when a separate preview LOD was delivered
                if (model3d?.splat_url && previewUrl !== model3d.splat_url) {
                    const fullMesh = new SplatMesh({ url: model3d.splat_url });
                    fullMesh.initialized.then(() => {
                        if (disposed) {
                            fullMesh.dispose();
                            return;
                        }
                        scene.add(fullMesh);
                        if (activeMesh) {
                            scene.remove(activeMesh);
                            activeMesh.dispose();
                        }
                        activeMesh = fullMesh;
                        setLoadState({ stage: 'ready', progress: 100, lod: 'full' });
                    }).catch(() => {
                        // Keep preview LOD alive quietly if full download drops on 4G
                    });
                }

                resizeObserver = new ResizeObserver(() => {
                    if (disposed || !container || !renderer) return;
                    const w = Math.max(1, container.clientWidth);
                    const h = Math.max(1, container.clientHeight);
                    camera.aspect = w / h;
                    camera.updateProjectionMatrix();
                    renderer.setSize(w, h);
                });
                resizeObserver.observe(container);

                const tempVec = new THREE.Vector3();
                const defaultDist = Math.hypot(
                    cfg.position[0] - cfg.target[0],
                    cfg.position[1] - cfg.target[1],
                    cfg.position[2] - cfg.target[2]
                ) || 4.6;

                let lastFrameTs = performance.now();
                let lowFpsAccumMs = 0;
                let lastUiUpdateTs = 0;
                let lastAngleReport = -1;

                const tick = (now) => {
                    if (disposed) return;
                    rafId = requestAnimationFrame(tick);

                    const dt = Math.min(250, Math.max(1, now - lastFrameTs));
                    lastFrameTs = now;

                    // FPS watchdog: fall back silently if device stays under 18 FPS for 2s
                    const fps = 1000 / dt;
                    if (fps < 18) {
                        lowFpsAccumMs += dt;
                        if (lowFpsAccumMs >= 2000 && onFallbackRef.current) {
                            onFallbackRef.current('low_fps');
                            return;
                        }
                    } else {
                        lowFpsAccumMs = Math.max(0, lowFpsAccumMs - dt * 0.5);
                    }

                    // Camera fly-to tween
                    const tw = tweenRef.current;
                    if (tw) {
                        const rawT = Math.min(1, (now - tw.start) / tw.duration);
                        const eased = 1 - Math.pow(1 - rawT, 3);
                        camera.position.set(
                            tw.fromPos[0] + (tw.toPos[0] - tw.fromPos[0]) * eased,
                            tw.fromPos[1] + (tw.toPos[1] - tw.fromPos[1]) * eased,
                            tw.fromPos[2] + (tw.toPos[2] - tw.fromPos[2]) * eased
                        );
                        controls.target.set(
                            tw.fromTarget[0] + (tw.toTarget[0] - tw.fromTarget[0]) * eased,
                            tw.fromTarget[1] + (tw.toTarget[1] - tw.fromTarget[1]) * eased,
                            tw.fromTarget[2] + (tw.toTarget[2] - tw.fromTarget[2]) * eased
                        );
                        if (rawT >= 1) tweenRef.current = null;
                    }

                    controls.update();
                    renderer.render(scene, camera);

                    if (now - lastUiUpdateTs >= 80) {
                        lastUiUpdateTs = now;
                        const dist = camera.position.distanceTo(controls.target);
                        setZoomPct(Math.round((defaultDist / Math.max(0.1, dist)) * 100));

                        const az = ((Math.atan2(
                            camera.position.x - controls.target.x,
                            camera.position.z - controls.target.z
                        ) * 180) / Math.PI + 360) % 360;
                        const roundedAz = Math.round(az);
                        if (Math.abs(roundedAz - lastAngleReport) >= 3 && onAngleChangeRef.current) {
                            lastAngleReport = roundedAz;
                            onAngleChangeRef.current(roundedAz);
                        }

                        const projectList = (items) =>
                            items
                                .filter((it) => it && it.world_pos)
                                .map((it) => {
                                    tempVec.set(it.world_pos.x, it.world_pos.y, it.world_pos.z);
                                    tempVec.project(camera);
                                    const inFront = tempVec.z >= -1 && tempVec.z <= 1;
                                    const xPct = (tempVec.x * 0.5 + 0.5) * 100;
                                    const yPct = (-tempVec.y * 0.5 + 0.5) * 100;
                                    const onScreen = inFront && xPct >= 2 && xPct <= 98 && yPct >= 2 && yPct <= 92;
                                    return onScreen ? { item: it, xPct, yPct } : null;
                                })
                                .filter(Boolean);

                        setProjectedPins({
                            hotspots: projectList(hotspotsRef.current),
                            defects: showDefectsRef.current ? projectList(defectsRef.current) : [],
                        });
                    }
                };

                rafId = requestAnimationFrame(tick);
            } catch {
                if (!disposed && onFallbackRef.current) onFallbackRef.current('init_error');
            }
        }

        boot();

        return () => {
            disposed = true;
            if (rafId) cancelAnimationFrame(rafId);
            if (resizeObserver) resizeObserver.disconnect();
            if (renderer?.domElement && handleContextLost) {
                renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
            }
            if (renderer?.domElement && handleDblClick) {
                renderer.domElement.removeEventListener('dblclick', handleDblClick);
            }
            if (controls) controls.dispose();
            if (activeMesh && typeof activeMesh.dispose === 'function') activeMesh.dispose();
            if (sparkRenderer && typeof sparkRenderer.dispose === 'function') sparkRenderer.dispose();
            if (renderer) renderer.dispose();
        };
    }, [model3d?.splat_url, model3d?.splat_preview_url, initialAngleDeg]);

    return (
        <div className="spinner-stage splat-stage">
            <div
                className="spinner-viewport splat-viewport"
                role="region"
                aria-label={`${vehicleTitle} free-orbit 3D Gaussian Splat viewer`}
            >
                <div ref={hostRef} className="splat-canvas-host" />

                {loadState.stage !== 'ready' && (
                    <div className="splat-loading-overlay" role="status" aria-live="polite">
                        <div className="spinner" />
                        <span>Loading Free-Orbit 3D… {loadState.progress}%</span>
                    </div>
                )}

                {projectedPins.hotspots.map(({ item: h, xPct, yPct }) => {
                    const isActive = activeHotspot?.id === h.id;
                    const isProof = h.hotspot_type === 'proof_shot';
                    return (
                        <button
                            key={`3d-h-${h.id}`}
                            type="button"
                            className={`hotspot-pin${isProof ? ' proof' : ' feature'}${isActive ? ' active' : ''}`}
                            style={{ left: `${xPct}%`, top: `${yPct}%` }}
                            onClick={() => onSelectHotspot && onSelectHotspot(isActive ? null : h)}
                            aria-label={`${isProof ? 'Proof shot' : 'Feature'}: ${h.title}`}
                            aria-pressed={isActive}
                        >
                            {isProof ? <FaShieldAlt aria-hidden="true" /> : <FaStar aria-hidden="true" />}
                        </button>
                    );
                })}

                {projectedPins.defects.map(({ item: d, xPct, yPct }) => {
                    const isActive = activeDefect?.id === d.id;
                    return (
                        <button
                            key={`3d-d-${d.id}`}
                            type="button"
                            className={`defect-pin severity-${d.severity}${isActive ? ' active' : ''}`}
                            style={{ left: `${xPct}%`, top: `${yPct}%` }}
                            onClick={() => onSelectDefect && onSelectDefect(isActive ? null : d)}
                            aria-label={`Exterior defect (${d.severity}): ${d.panel_zone} ${d.defect_type}`}
                            aria-pressed={isActive}
                        >
                            <FaExclamationTriangle aria-hidden="true" />
                        </button>
                    );
                })}

                <div className="spinner-hud-top">
                    <span className="spinner-pill accent">
                        <FaCube aria-hidden="true" /> True 3D Free Orbit
                    </span>
                    <span className="spinner-pill">
                        {loadState.lod === 'full' ? 'HD 3D' : 'Streaming 3D'} · {zoomPct}%
                    </span>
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
                                onClick={() => onSelectHotspot && onSelectHotspot(null)}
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
                    <span className="spinner-hint">
                        Drag to orbit 3D · Pinch or scroll to zoom · Double-click to inspect
                    </span>

                    <div className="spinner-btn-group">
                        <button type="button" className="btn btn-outline btn-sm" onClick={() => adjustZoom(1.25)} aria-label="Zoom out 3D">
                            <FaSearchMinus aria-hidden="true" />
                        </button>
                        <button type="button" className="btn btn-outline btn-sm" onClick={() => adjustZoom(0.8)} aria-label="Zoom in 3D">
                            <FaSearchPlus aria-hidden="true" />
                        </button>
                        <button type="button" className="btn btn-outline btn-sm" onClick={resetView} aria-label="Reset 3D camera">
                            <FaRedo aria-hidden="true" />
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
}

export default GaussianSplatViewer;
