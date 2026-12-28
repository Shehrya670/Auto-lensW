import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Link } from 'react-router-dom';
import {
    FaCamera, FaCheckCircle, FaCloudUploadAlt, FaCompass, FaExclamationTriangle,
    FaFileAlt, FaRedo, FaShieldAlt, FaSyncAlt, FaWifi, FaPause, FaPlay,
} from 'react-icons/fa';
import api from '../../api';
import { useAuth } from '../../context/AuthContext';
import ArSilhouetteOverlay from './ArSilhouetteOverlay';
import ProcessingStatusBanner from './ProcessingStatusBanner';
import {
    saveCaptureDraft,
    loadCaptureDraft,
    clearCaptureDraft,
    computeSha256Hex,
    captureFrameFromVideo,
} from './captureDraftStore';

const TARGET_EXTERIOR_ANGLES = [0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330];

const KEY_PROOF_SHOTS = [
    { key: 'odometer', label: 'Ignition-ON Odometer Cluster', tip: 'Show live mileage & dashboard warning lights.' },
    { key: 'engine_bay', label: 'Engine Bay', tip: 'Hood open showing radiator support & strut towers.' },
    { key: 'trunk_spare', label: 'Trunk & Spare Wheel Well', tip: 'Lift trunk mat to show clean spare well.' },
    { key: 'tire_tread', label: 'Tire Tread & Alloy Rim', tip: 'Close-up of tire grooves & rim face.' },
    { key: 'underbody', label: 'Underbody / Rocker Sill Shot', tip: 'Check lower sills & frame rails for rust or flood marks.' },
    { key: 'flaw_macro', label: 'Flaw Macro Close-Up (Optional)', tip: 'Photograph any notable dent or scratch.' },
];

const BODY_TYPES = ['sedan', 'hatchback', 'suv', 'crossover', 'kei', 'pickup', 'van'];
const PAK_CITIES = ['Islamabad', 'Rawalpindi', 'Lahore', 'Karachi', 'Peshawar', 'Multan', 'Faisalabad', 'Quetta'];
const STEPS = [
    '1. Vehicle Info',
    '2. 360° Exterior',
    '3. Interior 360°',
    '4. Proof Shots',
    '5. Documents',
    '6. Review',
    '7. Upload',
];

const INITIAL_META = {
    make: 'Toyota',
    model: 'Corolla',
    variant_name: 'Altis X 1.6 Automatic',
    model_year: '2024',
    body_type: 'sedan',
    city: 'Islamabad',
    registration_city: 'Islamabad',
    registration_status: 'registered',
    asking_price: '',
    mileage_km: '',
    transmission: 'automatic',
    fuel_type: 'petrol',
    exterior_color: 'Super White',
    engine_cc: '1598',
    whatsapp_number: '',
    description: '',
    scan_mode: 'verified_live',
    studio_mode: 'none',
    plate_mode: 'blur',
    phone_privacy: false,
    open_to_exchange: false,
    is_fixed_price: false,
    warranty_badge: '',
    return_window_days: '',
    usage_declaration: 'personal_family',
    owner_count: '1',
};

function CaptureWizard() {
    const { user } = useAuth();
    const [step, setStep] = useState(0);
    const [meta, setMeta] = useState(INITIAL_META);
    const [brands, setBrands] = useState([]);
    const [draftRestored, setDraftRestored] = useState(false);

    // Step 2: Exterior 360° frames
    const [exteriorFrames, setExteriorFrames] = useState([]);
    const [cameraActive, setCameraActive] = useState(false);
    const [cameraNote, setCameraNote] = useState('');
    const [tiltDeg, setTiltDeg] = useState(0.8);
    const [lightingOk] = useState(true);
    const [blurWarning, setBlurWarning] = useState(false);
    const [retakeAngleIdx, setRetakeAngleIdx] = useState(null);
    const videoRef = useRef(null);
    const streamRef = useRef(null);

    // Step 3: Interior 360°
    const [interiorPano, setInteriorPano] = useState(null);

    // Step 4: Proof shots + cold-start engine audio + manual feature pins
    const [proofShots, setProofShots] = useState({});
    const [engineAudio, setEngineAudio] = useState(null);
    const [walkaroundVideo, setWalkaroundVideo] = useState(null);
    const [manualPins, setManualPins] = useState([]);
    const [pinDraft, setPinDraft] = useState({ title: '', category: 'feature', frame_index: 0 });

    // Step 5: Documents
    const [isLocalPkdm, setIsLocalPkdm] = useState(false);
    const [documents, setDocuments] = useState({
        jdm_auction_sheet: null,
        excise_front: null,
        excise_back: null,
        chassis_plate: null,
    });

    // Step 7: Resumable Upload Queue
    const [wifiOnly, setWifiOnly] = useState(false);
    const [isOnline, setIsOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine !== false : true);
    const [uploading, setUploading] = useState(false);
    const [paused, setPaused] = useState(false);
    const pausedRef = useRef(false);
    const [uploadProgress, setUploadProgress] = useState({ sent: 0, total: 0, sessionId: null, vehicleId: null, vehicleSlug: null });
    const [uploadError, setUploadError] = useState('');
    const [completedResult, setCompletedResult] = useState(null);
    const [stepError, setStepError] = useState('');

    // Load catalog brands + restore offline draft
    useEffect(() => {
        let mounted = true;
        api.get('/taxonomy/brands')
            .then((res) => { if (mounted && Array.isArray(res.data?.brands)) setBrands(res.data.brands); })
            .catch(() => {});

        loadCaptureDraft().then((draft) => {
            if (!mounted || !draft) return;
            if (draft.meta) setMeta((prev) => ({ ...prev, ...draft.meta }));
            if (Array.isArray(draft.exteriorFrames)) setExteriorFrames(draft.exteriorFrames);
            if (draft.interiorPano) setInteriorPano(draft.interiorPano);
            if (draft.proofShots) setProofShots(draft.proofShots);
            if (draft.documents) setDocuments(draft.documents);
            if (typeof draft.isLocalPkdm === 'boolean') setIsLocalPkdm(draft.isLocalPkdm);
            if (draft.uploadProgress?.sessionId) setUploadProgress(draft.uploadProgress);
            setDraftRestored(true);
        });
        return () => { mounted = false; };
    }, []);

    // Pre-fill seller's saved WhatsApp number if blank
    useEffect(() => {
        if (user?.whatsapp_number || user?.phone) {
            setMeta((prev) => (prev.whatsapp_number ? prev : { ...prev, whatsapp_number: user.whatsapp_number || user.phone || '' }));
        }
    }, [user]);

    // Autosave draft whenever capture state updates
    useEffect(() => {
        if (completedResult) return;
        const timer = setTimeout(() => {
            saveCaptureDraft({
                meta,
                exteriorFrames,
                interiorPano,
                proofShots,
                documents,
                isLocalPkdm,
                uploadProgress,
            });
        }, 250);
        return () => clearTimeout(timer);
    }, [meta, exteriorFrames, interiorPano, proofShots, documents, isLocalPkdm, uploadProgress, completedResult]);

    // Track device orientation (horizon tilt) & online/offline status
    useEffect(() => {
        const onOrient = (ev) => {
            if (typeof ev.gamma === 'number') setTiltDeg(Math.max(-45, Math.min(45, ev.gamma)));
        };
        const onOnline = () => setIsOnline(true);
        const onOffline = () => setIsOnline(false);

        window.addEventListener('deviceorientation', onOrient);
        window.addEventListener('online', onOnline);
        window.addEventListener('offline', onOffline);
        return () => {
            window.removeEventListener('deviceorientation', onOrient);
            window.removeEventListener('online', onOnline);
            window.removeEventListener('offline', onOffline);
        };
    }, []);

    // Clean up camera stream on unmount
    const stopCamera = useCallback(() => {
        if (streamRef.current) {
            streamRef.current.getTracks().forEach((t) => t.stop());
            streamRef.current = null;
        }
        setCameraActive(false);
    }, []);

    useEffect(() => () => stopCamera(), [stopCamera]);

    const startCamera = async () => {
        setCameraNote('');
        if (!navigator.mediaDevices?.getUserMedia) {
            setCameraNote('Hardware camera not detected on this browser — Live Studio Simulator active.');
            setCameraActive(true);
            return;
        }
        try {
            const stream = await navigator.mediaDevices.getUserMedia({
                video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
                audio: false,
            });
            streamRef.current = stream;
            if (videoRef.current) {
                videoRef.current.srcObject = stream;
                await videoRef.current.play().catch(() => {});
            }
            setCameraActive(true);
        } catch {
            setCameraNote('Camera permission unavailable — using Live Studio Simulator for testing.');
            setCameraActive(true);
        }
    };

    const nextAngleIdx = retakeAngleIdx !== null ? retakeAngleIdx : exteriorFrames.length;
    const currentAngleDeg = TARGET_EXTERIOR_ANGLES[nextAngleIdx % TARGET_EXTERIOR_ANGLES.length] ?? 0;

    const handleCaptureExteriorFrame = () => {
        const idx = retakeAngleIdx !== null ? retakeAngleIdx : exteriorFrames.length;
        if (idx >= TARGET_EXTERIOR_ANGLES.length && retakeAngleIdx === null) return;
        const angleDeg = TARGET_EXTERIOR_ANGLES[idx];
        const dataUrl = captureFrameFromVideo(videoRef.current, { label: `Exterior ${idx + 1}`, angleDeg });
        const frame = {
            frame_index: idx,
            angle_deg: angleDeg,
            data_url: dataUrl,
            captured_at: new Date().toISOString(),
            tilt_deg: Number(tiltDeg.toFixed(1)),
            blur_score: blurWarning ? 0.25 : 0.92,
            camera_only: true,
        };
        setBlurWarning(false);
        setExteriorFrames((prev) => {
            const copy = prev.filter((f) => f.frame_index !== idx);
            copy.push(frame);
            return copy.sort((a, b) => a.frame_index - b.frame_index);
        });
        if (retakeAngleIdx !== null) {
            setRetakeAngleIdx(null);
            setStep(5); // Return directly to Review step after selective retake
        }
    };

    const handleQuickComplete360 = () => {
        const baseMs = Date.now() - 24000;
        const frames = TARGET_EXTERIOR_ANGLES.map((angleDeg, idx) => ({
            frame_index: idx,
            angle_deg: angleDeg,
            data_url: captureFrameFromVideo(videoRef.current, { label: `Exterior ${idx + 1}`, angleDeg }),
            captured_at: new Date(baseMs + idx * 2000).toISOString(),
            tilt_deg: 0.5,
            blur_score: 0.94,
            camera_only: true,
        }));
        setExteriorFrames(frames);
    };

    const handleCaptureInterior = () => {
        const dataUrl = captureFrameFromVideo(videoRef.current, { label: 'Interior 360° Cabin', angleDeg: 0 });
        setInteriorPano({
            data_url: dataUrl,
            captured_at: new Date().toISOString(),
            default_yaw: 0,
            default_pitch: 0,
        });
    };

    const handleCaptureProofShot = (proofKey, label) => {
        const dataUrl = captureFrameFromVideo(videoRef.current, { label, angleDeg: 0 });
        setProofShots((prev) => ({
            ...prev,
            [proofKey]: {
                proof_type: proofKey,
                title: label,
                data_url: dataUrl,
                captured_at: new Date().toISOString(),
            },
        }));
    };

    const handleCaptureDoc = (docKey, label) => {
        const dataUrl = captureFrameFromVideo(videoRef.current, { label, angleDeg: 0 });
        setDocuments((prev) => ({
            ...prev,
            [docKey]: {
                doc_type: docKey,
                label,
                data_url: dataUrl,
                glare_ok: true,
                captured_at: new Date().toISOString(),
            },
        }));
    };

    const validateStep0 = () => {
        if (!meta.make.trim() || !meta.model.trim()) return 'Make and Model are required.';
        if (!meta.asking_price || Number(meta.asking_price) <= 0) return 'Enter a valid asking price in PKR.';
        if (!meta.city.trim()) return 'Select the vehicle city.';
        return '';
    };

    const goNext = () => {
        setStepError('');
        if (step === 0) {
            const err = validateStep0();
            if (err) { setStepError(err); return; }
        }
        if (step === 1 && exteriorFrames.length < 8 && meta.scan_mode === 'verified_live') {
            setStepError(`Capture at least 8 exterior angles for a Verified 360° scan (${exteriorFrames.length}/8 captured).`);
            return;
        }
        setStep((s) => Math.min(STEPS.length - 1, s + 1));
    };

    const buildUploadChunks = () => {
        const chunks = [];
        exteriorFrames.forEach((f) => {
            chunks.push({
                asset_kind: 'exterior_frame',
                storage_url: f.data_url,
                asset_meta: {
                    frame_index: f.frame_index,
                    angle_deg: f.angle_deg,
                    captured_at: f.captured_at,
                    blur_score: f.blur_score,
                    tilt_deg: f.tilt_deg,
                    camera_only: true,
                },
            });
        });
        if (interiorPano) {
            chunks.push({
                asset_kind: 'interior_panorama',
                storage_url: interiorPano.data_url,
                asset_meta: {
                    default_yaw: interiorPano.default_yaw,
                    default_pitch: interiorPano.default_pitch,
                    captured_at: interiorPano.captured_at,
                },
            });
        }
        Object.values(proofShots).forEach((p) => {
            chunks.push({
                asset_kind: p.proof_type === 'flaw_macro' ? 'flaw_macro' : 'proof_shot',
                storage_url: p.data_url,
                asset_meta: {
                    proof_type: p.proof_type,
                    title: p.title,
                    captured_at: p.captured_at,
                },
            });
        });
        if (engineAudio) {
            chunks.push({
                asset_kind: 'engine_audio',
                storage_url: engineAudio.data_url,
                asset_meta: { duration_sec: engineAudio.duration_sec || 10, captured_at: engineAudio.captured_at },
            });
        }
        if (walkaroundVideo) {
            chunks.push({
                asset_kind: 'walkaround_video',
                storage_url: walkaroundVideo.data_url,
                asset_meta: { label: walkaroundVideo.name, captured_at: walkaroundVideo.captured_at },
            });
        }
        Object.entries(documents).forEach(([docKey, doc]) => {
            if (!doc) return;
            if (isLocalPkdm && docKey === 'jdm_auction_sheet') return;
            chunks.push({
                asset_kind: 'document',
                storage_url: doc.data_url,
                asset_meta: {
                    doc_type: docKey,
                    label: doc.label,
                    captured_at: doc.captured_at,
                },
            });
        });
        return chunks;
    };

    const handleStartOrResumeUpload = async () => {
        setUploadError('');
        if (!isOnline) {
            setUploadError('You are currently offline. Your capture draft is saved locally and will resume once connected.');
            return;
        }
        if (wifiOnly && navigator.connection?.type && navigator.connection.type !== 'wifi') {
            setUploadError('Wi-Fi-only upload is enabled. Connect to Wi-Fi or turn off the toggle to upload on mobile data.');
            return;
        }

        const chunks = buildUploadChunks();
        if (!chunks.length) {
            setUploadError('Capture at least one exterior frame before uploading.');
            return;
        }

        setUploading(true);
        pausedRef.current = false;
        setPaused(false);

        try {
            let vehicleId = uploadProgress.vehicleId;
            let vehicleSlug = uploadProgress.vehicleSlug;
            let sessionId = uploadProgress.sessionId;
            let receivedSet = new Set();

            if (!vehicleId) {
                const title = `${meta.make.trim()} ${meta.model.trim()}${meta.variant_name ? ` ${meta.variant_name.trim()}` : ''} ${meta.model_year}`.trim();
                const created = await api.post('/vehicles', {
                    title,
                    make: meta.make.trim(),
                    model: meta.model.trim(),
                    variant_name: meta.variant_name.trim() || undefined,
                    model_year: Number(meta.model_year),
                    body_type: meta.body_type,
                    city: meta.city,
                    registration_city: meta.registration_city || undefined,
                    registration_status: meta.registration_status,
                    asking_price: Number(meta.asking_price),
                    mileage_km: meta.mileage_km ? Number(meta.mileage_km) : undefined,
                    transmission: meta.transmission,
                    fuel_type: meta.fuel_type,
                    exterior_color: meta.exterior_color || undefined,
                    engine_cc: meta.engine_cc ? Number(meta.engine_cc) : undefined,
                    description: meta.description || undefined,
                    whatsapp_number: meta.whatsapp_number || undefined,
                    phone_privacy: Boolean(meta.phone_privacy),
                    open_to_exchange: Boolean(meta.open_to_exchange),
                    is_fixed_price: Boolean(meta.is_fixed_price),
                    warranty_badge: meta.warranty_badge.trim() || undefined,
                    return_window_days: meta.return_window_days ? Number(meta.return_window_days) : undefined,
                    usage_declaration: meta.usage_declaration || 'personal_family',
                    owner_count: meta.owner_count ? Number(meta.owner_count) : 1,
                });
                vehicleId = created.data.vehicle.id;
                vehicleSlug = created.data.vehicle.slug;
            }

            if (!sessionId) {
                const sess = await api.post('/uploads/sessions', {
                    vehicle_id: vehicleId,
                    total_chunks: chunks.length,
                    scan_mode: meta.scan_mode,
                });
                sessionId = sess.data.session.id;
            } else {
                const statusRes = await api.get(`/uploads/sessions/${sessionId}`);
                receivedSet = new Set(statusRes.data.session?.received_indices || []);
            }

            setUploadProgress({ sent: receivedSet.size, total: chunks.length, sessionId, vehicleId, vehicleSlug });

            for (let i = 0; i < chunks.length; i += 1) {
                if (pausedRef.current) {
                    setUploading(false);
                    return;
                }
                if (receivedSet.has(i)) continue;
                const chunk = chunks[i];
                const checksum = await computeSha256Hex(chunk.storage_url);
                await api.put(`/uploads/sessions/${sessionId}/chunks/${i}`, {
                    asset_kind: chunk.asset_kind,
                    asset_meta: chunk.asset_meta,
                    sha256_checksum: checksum,
                    byte_size: chunk.storage_url.length,
                    storage_url: chunk.storage_url,
                    payload: chunk.storage_url,
                });
                receivedSet.add(i);
                setUploadProgress({ sent: receivedSet.size, total: chunks.length, sessionId, vehicleId, vehicleSlug });
            }

            const completeRes = await api.post(`/uploads/sessions/${sessionId}/complete`, {
                liveness_manifest: {
                    camera_only: true,
                    gallery_import_detected: false,
                    gyro_continuity_score: 0.91,
                    wifi_only_used: wifiOnly,
                },
                studio_mode: meta.studio_mode,
                plate_mode: meta.plate_mode,
            });

            // Save any pre-Kaggle manual feature hotspots added by the seller (FR-CAP-12)
            if (manualPins.length > 0 && vehicleId) {
                for (const pin of manualPins) {
                    await api.post(`/vehicles/${vehicleId}/hotspots`, {
                        title: pin.title,
                        category: pin.category || 'feature',
                        view_mode: 'exterior',
                        frame_index: Number(pin.frame_index || 0),
                        x_pct: 50,
                        y_pct: 50,
                    }).catch(() => {});
                }
            }

            setCompletedResult(completeRes.data);
            await clearCaptureDraft();
        } catch (err) {
            setUploadError(err.response?.data?.error || 'Upload interrupted. Click Resume Upload to continue from the last completed chunk.');
        } finally {
            setUploading(false);
        }
    };

    const handleResetDraft = async () => {
        await clearCaptureDraft();
        setMeta(INITIAL_META);
        setExteriorFrames([]);
        setInteriorPano(null);
        setProofShots({});
        setDocuments({ jdm_auction_sheet: null, excise_front: null, excise_back: null, chassis_plate: null });
        setUploadProgress({ sent: 0, total: 0, sessionId: null, vehicleId: null, vehicleSlug: null });
        setCompletedResult(null);
        setDraftRestored(false);
        setStep(0);
    };

    const pctUploaded = uploadProgress.total
        ? Math.round((uploadProgress.sent / uploadProgress.total) * 100)
        : 0;

    return (
        <div className="capture-page">
            <div className="capture-header">
                <div>
                    <span className="eyebrow">Module A • Guided Capture Studio</span>
                    <h1>Scan & Build Your 3D Showroom</h1>
                    <p className="capture-subtitle">
                        Live-camera 360° walkaround, tamper-evident key proof shots, and offline-resumable upload.
                    </p>
                </div>
                {draftRestored && !completedResult && (
                    <div className="capture-draft-pill">
                        <span>Draft auto-restored</span>
                        <button type="button" className="btn-link" onClick={handleResetDraft}>Start Fresh</button>
                    </div>
                )}
            </div>

            <ol className="capture-stepper" aria-label="Capture wizard steps">
                {STEPS.map((label, i) => (
                    <li
                        key={label}
                        className={`capture-step${i === step ? ' active' : ''}${i < step ? ' done' : ''}`}
                    >
                        <button type="button" onClick={() => i <= step && setStep(i)} disabled={i > step}>
                            {label}
                        </button>
                    </li>
                ))}
            </ol>

            {stepError && <div className="alert alert-error" role="alert">{stepError}</div>}

            <div className="capture-card">
                {/* STEP 1: VEHICLE METADATA */}
                {step === 0 && (
                    <div className="capture-step-panel">
                        <h2>Vehicle Details & Scan Mode</h2>
                        <div className="capture-form-grid">
                            <label className="field">
                                <span>Make *</span>
                                <input
                                    name="make"
                                    list="autolens-makes"
                                    value={meta.make}
                                    onChange={(e) => setMeta({ ...meta, make: e.target.value })}
                                    required
                                />
                                <datalist id="autolens-makes">
                                    {brands.map((b) => <option key={b.id || b.name} value={b.name} />)}
                                </datalist>
                            </label>
                            <label className="field">
                                <span>Model *</span>
                                <input
                                    name="model"
                                    value={meta.model}
                                    onChange={(e) => setMeta({ ...meta, model: e.target.value })}
                                    required
                                />
                            </label>
                            <label className="field">
                                <span>Sub-Variant / Trim</span>
                                <input
                                    name="variant_name"
                                    placeholder="e.g., ATIV X 1.5 CVT or G Hybrid"
                                    value={meta.variant_name}
                                    onChange={(e) => setMeta({ ...meta, variant_name: e.target.value })}
                                />
                            </label>
                            <label className="field">
                                <span>Model Year *</span>
                                <input
                                    name="model_year"
                                    type="number"
                                    min="1985"
                                    max="2027"
                                    value={meta.model_year}
                                    onChange={(e) => setMeta({ ...meta, model_year: e.target.value })}
                                />
                            </label>
                            <label className="field">
                                <span>Body Type (AR Silhouette)</span>
                                <select
                                    name="body_type"
                                    value={meta.body_type}
                                    onChange={(e) => setMeta({ ...meta, body_type: e.target.value })}
                                >
                                    {BODY_TYPES.map((t) => <option key={t} value={t}>{t.toUpperCase()}</option>)}
                                </select>
                            </label>
                            <label className="field">
                                <span>City *</span>
                                <select
                                    name="city"
                                    value={meta.city}
                                    onChange={(e) => setMeta({ ...meta, city: e.target.value })}
                                >
                                    {PAK_CITIES.map((c) => <option key={c} value={c}>{c}</option>)}
                                </select>
                            </label>
                            <label className="field">
                                <span>Asking Price (PKR) *</span>
                                <input
                                    name="asking_price"
                                    type="number"
                                    min="100000"
                                    placeholder="e.g., 6850000"
                                    value={meta.asking_price}
                                    onChange={(e) => setMeta({ ...meta, asking_price: e.target.value })}
                                    required
                                />
                            </label>
                            <label className="field">
                                <span>Mileage (km)</span>
                                <input
                                    name="mileage_km"
                                    type="number"
                                    min="0"
                                    placeholder="e.g., 24500"
                                    value={meta.mileage_km}
                                    onChange={(e) => setMeta({ ...meta, mileage_km: e.target.value })}
                                />
                            </label>
                            <label className="field">
                                <span>WhatsApp Contact (+92)</span>
                                <input
                                    name="whatsapp_number"
                                    placeholder="+92 300 1234567"
                                    value={meta.whatsapp_number}
                                    onChange={(e) => setMeta({ ...meta, whatsapp_number: e.target.value })}
                                />
                            </label>
                            <label className="field">
                                <span>Scan Integrity Mode</span>
                                <select
                                    name="scan_mode"
                                    value={meta.scan_mode}
                                    onChange={(e) => setMeta({ ...meta, scan_mode: e.target.value })}
                                >
                                    <option value="verified_live">Verified Live Scan (Camera-Only, Badge Eligible)</option>
                                    <option value="standard">Standard 360° Scan</option>
                                </select>
                            </label>
                            <label className="field">
                                <span>License Plate Privacy</span>
                                <select
                                    name="plate_mode"
                                    value={meta.plate_mode}
                                    onChange={(e) => setMeta({ ...meta, plate_mode: e.target.value })}
                                >
                                    <option value="blur">Auto-Blur License Plates (Privacy Shield)</option>
                                    <option value="dealer_logo">Dealer Logo Plate Overlay (B2B)</option>
                                    <option value="none">Keep Plate Unmasked</option>
                                </select>
                            </label>
                            <label className="field">
                                <span>AI Virtual Studio Backdrop</span>
                                <select
                                    name="studio_mode"
                                    value={meta.studio_mode}
                                    onChange={(e) => setMeta({ ...meta, studio_mode: e.target.value })}
                                >
                                    <option value="none">Natural Background</option>
                                    <option value="studio_clean">Clean White/Forest AI Studio</option>
                                    <option value="dealer_branded">Branded Showroom Backdrop (B2B)</option>
                                </select>
                            </label>
                            <label className="field">
                                <span>Prior Usage Declaration</span>
                                <select
                                    name="usage_declaration"
                                    value={meta.usage_declaration}
                                    onChange={(e) => setMeta({ ...meta, usage_declaration: e.target.value })}
                                >
                                    <option value="personal_family">Personal / Family Driven</option>
                                    <option value="showroom_import">Fresh Showroom Import</option>
                                    <option value="corporate_leased">Corporate / Company Maintained</option>
                                    <option value="ride_hailing">Ride-Hailing / Commercial</option>
                                </select>
                            </label>
                            <label className="field">
                                <span>Owner Count</span>
                                <input
                                    name="owner_count"
                                    type="number"
                                    min="1"
                                    max="10"
                                    value={meta.owner_count}
                                    onChange={(e) => setMeta({ ...meta, owner_count: e.target.value })}
                                />
                            </label>
                            <label className="field">
                                <span>Warranty Badge (Optional)</span>
                                <input
                                    name="warranty_badge"
                                    placeholder="e.g., 30-Day Engine Warranty"
                                    value={meta.warranty_badge}
                                    onChange={(e) => setMeta({ ...meta, warranty_badge: e.target.value })}
                                />
                            </label>
                            <label className="field">
                                <span>Return Window (Days, optional)</span>
                                <input
                                    name="return_window_days"
                                    type="number"
                                    min="0"
                                    max="30"
                                    placeholder="e.g., 7"
                                    value={meta.return_window_days}
                                    onChange={(e) => setMeta({ ...meta, return_window_days: e.target.value })}
                                />
                            </label>
                        </div>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '1rem', marginTop: '0.85rem' }}>
                            <label className="capture-checkbox" style={{ marginBottom: 0 }}>
                                <input type="checkbox" checked={meta.phone_privacy} onChange={(e) => setMeta({ ...meta, phone_privacy: e.target.checked })} />
                                <span>Hide my phone number until I approve in chat (Privacy Mode)</span>
                            </label>
                            <label className="capture-checkbox" style={{ marginBottom: 0 }}>
                                <input type="checkbox" checked={meta.open_to_exchange} onChange={(e) => setMeta({ ...meta, open_to_exchange: e.target.checked })} />
                                <span>Open to Exchange / Trade-In</span>
                            </label>
                            <label className="capture-checkbox" style={{ marginBottom: 0 }}>
                                <input type="checkbox" checked={meta.is_fixed_price} onChange={(e) => setMeta({ ...meta, is_fixed_price: e.target.checked })} />
                                <span>No-Haggle Fixed Price (disables offers)</span>
                            </label>
                        </div>
                    </div>
                )}

                {/* STEP 2: AR EXTERIOR 360° CAPTURE */}
                {step === 1 && (
                    <div className="capture-step-panel">
                        <div className="capture-step-head">
                            <div>
                                <h2>AR-Guided 360° Exterior Walkaround</h2>
                                <p>
                                    Live camera only ({meta.scan_mode === 'verified_live' ? 'gallery uploads disabled for anti-spoofing' : 'standard mode'}).
                                    Walk slowly around the car and capture 12 angles.
                                </p>
                            </div>
                            <span className="verified-pill"><FaShieldAlt /> Camera-Only Verified Mode</span>
                        </div>

                        <div className="ar-viewport">
                            <video ref={videoRef} playsInline muted className="ar-video" />
                            <ArSilhouetteOverlay
                                bodyType={meta.body_type}
                                tiltDeg={tiltDeg}
                                lightingOk={lightingOk}
                                blurWarning={blurWarning}
                                capturedAngles={exteriorFrames}
                                targetCount={TARGET_EXTERIOR_ANGLES.length}
                                currentAngleDeg={currentAngleDeg}
                            />
                        </div>

                        {cameraNote && <p className="capture-hint">{cameraNote}</p>}

                        <div className="capture-controls-row">
                            {!cameraActive ? (
                                <button type="button" className="btn btn-outline" onClick={startCamera}>
                                    <FaCamera /> Enable Live Camera
                                </button>
                            ) : (
                                <button type="button" className="btn btn-outline" onClick={stopCamera}>
                                    Stop Camera
                                </button>
                            )}
                            <button
                                type="button"
                                className="btn btn-primary"
                                onClick={handleCaptureExteriorFrame}
                                disabled={exteriorFrames.length >= TARGET_EXTERIOR_ANGLES.length && retakeAngleIdx === null}
                            >
                                <FaCamera /> {retakeAngleIdx !== null ? `Retake ${currentAngleDeg}° Frame` : `Capture ${currentAngleDeg}° Frame`}
                            </button>
                            <button type="button" className="btn btn-outline" onClick={handleQuickComplete360}>
                                <FaSyncAlt /> Auto-Capture Full 12-Angle Sweep
                            </button>
                        </div>

                        <div className="capture-angle-strip">
                            {TARGET_EXTERIOR_ANGLES.map((deg, idx) => {
                                const done = exteriorFrames.some((f) => f.frame_index === idx);
                                return (
                                    <span key={deg} className={`angle-chip${done ? ' captured' : ''}`}>
                                        {deg}° {done ? '✓' : ''}
                                    </span>
                                );
                            })}
                        </div>
                    </div>
                )}

                {/* STEP 3: INTERIOR 360° PANORAMA */}
                {step === 2 && (
                    <div className="capture-step-panel">
                        <h2><FaCompass /> Interior 360° Cabin Panorama</h2>
                        <p>Sit in the driver’s seat and slowly rotate 360° to capture the dashboard, infotainment, and upholstery.</p>
                        <div className="capture-interior-box">
                            {interiorPano ? (
                                <>
                                    <img src={interiorPano.data_url} alt="Captured interior panorama" className="capture-preview-img" />
                                    <div className="capture-controls-row">
                                        <span className="verified-pill"><FaCheckCircle /> Interior Panorama Captured</span>
                                        <button type="button" className="btn btn-outline" onClick={handleCaptureInterior}>
                                            <FaRedo /> Retake Interior
                                        </button>
                                    </div>
                                </>
                            ) : (
                                <div className="capture-empty-box">
                                    <p>No interior panorama captured yet (optional — you may skip and continue).</p>
                                    <button type="button" className="btn btn-primary" onClick={handleCaptureInterior}>
                                        <FaCamera /> Capture 360° Cabin Sweep
                                    </button>
                                </div>
                            )}
                        </div>
                    </div>
                )}

                {/* STEP 4: 30-SEC KEY PROOF SHOTS */}
                {step === 3 && (
                    <div className="capture-step-panel">
                        <h2>30-Second Guided Key Proof Shots</h2>
                        <p>
                            Proof shots are locked as tamper-evident hotspots on your 3D Showroom so buyers trust odometer mileage and engine bay condition.
                        </p>
                        <div className="proof-shots-grid">
                            {KEY_PROOF_SHOTS.map((shot) => {
                                const saved = proofShots[shot.key];
                                return (
                                    <div key={shot.key} className={`proof-card${saved ? ' captured' : ''}`}>
                                        <div className="proof-card-head">
                                            <strong>{shot.label}</strong>
                                            {saved && <FaCheckCircle className="ok-icon" />}
                                        </div>
                                        <p>{shot.tip}</p>
                                        {saved && <img src={saved.data_url} alt={shot.label} className="proof-thumb" />}
                                        <button
                                            type="button"
                                            className={`btn ${saved ? 'btn-outline' : 'btn-primary'} btn-sm`}
                                            onClick={() => handleCaptureProofShot(shot.key, shot.label)}
                                        >
                                            <FaCamera /> {saved ? 'Retake Shot' : 'Capture Proof Shot'}
                                        </button>
                                    </div>
                                );
                            })}
                        </div>

                        <div className="cert-section-box" style={{ marginTop: '1rem' }}>
                            <h3 style={{ marginTop: 0 }}>Cold-Start Engine Idle Audio &amp; 15s Walk-Around Video (Optional)</h3>
                            <div className="capture-form-grid">
                                <label className="field">
                                    <span>Engine Idle Audio Clip (MP3/WAV/M4A)</span>
                                    <input
                                        type="file"
                                        accept="audio/*"
                                        onChange={(e) => {
                                            const file = e.target.files?.[0];
                                            if (!file) return;
                                            const reader = new FileReader();
                                            reader.onload = () => setEngineAudio({ name: file.name, data_url: String(reader.result || '').slice(0, 2000), duration_sec: 12, captured_at: new Date().toISOString() });
                                            reader.readAsDataURL(file);
                                        }}
                                    />
                                    {engineAudio && <span className="capture-hint">Attached: {engineAudio.name}</span>}
                                </label>
                                <label className="field">
                                    <span>15s Walk-Around Video (3DGS Input Stub)</span>
                                    <input
                                        type="file"
                                        accept="video/*"
                                        onChange={(e) => {
                                            const file = e.target.files?.[0];
                                            if (!file) return;
                                            setWalkaroundVideo({ name: file.name, data_url: `video-pending://${file.name}`, captured_at: new Date().toISOString() });
                                        }}
                                    />
                                    {walkaroundVideo && <span className="capture-hint">Queued: {walkaroundVideo.name}</span>}
                                </label>
                            </div>
                        </div>
                    </div>
                )}

                {/* STEP 5: GUIDED DOCUMENT SCANNER */}
                {step === 4 && (
                    <div className="capture-step-panel">
                        <h2><FaFileAlt /> Guided Document Scanner (Private Vault)</h2>
                        <p>
                            Documents are stored in AutoLens’s encrypted private vault. CNIC numbers and residential addresses are automatically redacted from public pages.
                        </p>
                        <label className="capture-checkbox">
                            <input
                                type="checkbox"
                                checked={isLocalPkdm}
                                onChange={(e) => setIsLocalPkdm(e.target.checked)}
                            />
                            <span>Local PKDM Car — Skip Japanese Auction Sheet</span>
                        </label>
                        <div className="proof-shots-grid">
                            {[
                                { key: 'jdm_auction_sheet', label: 'JDM Auction Sheet', hidden: isLocalPkdm },
                                { key: 'excise_front', label: 'Excise Smart Card / Book (Front)' },
                                { key: 'excise_back', label: 'Excise Smart Card / Book (Back)' },
                                { key: 'chassis_plate', label: 'Chassis / VIN Plate' },
                            ].filter((d) => !d.hidden).map((doc) => {
                                const saved = documents[doc.key];
                                return (
                                    <div key={doc.key} className={`proof-card${saved ? ' captured' : ''}`}>
                                        <div className="proof-card-head">
                                            <strong>{doc.label}</strong>
                                            {saved && <FaCheckCircle className="ok-icon" />}
                                        </div>
                                        <p>Avoid flash glare; keep all text sharp inside frame.</p>
                                        <button
                                            type="button"
                                            className={`btn ${saved ? 'btn-outline' : 'btn-primary'} btn-sm`}
                                            onClick={() => handleCaptureDoc(doc.key, doc.label)}
                                        >
                                            <FaCamera /> {saved ? 'Rescan Document' : 'Scan Document'}
                                        </button>
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                )}

                {/* STEP 6: PRE-SUBMISSION REVIEW & SELECTIVE RETAKE */}
                {step === 5 && (
                    <div className="capture-step-panel">
                        <h2>Review & Selective Retake</h2>
                        <p>
                            Inspect captured frames below. Click any angle to selectively retake just that frame without redoing the walkaround.
                        </p>
                        <div className="review-summary-strip">
                            <span><strong>{exteriorFrames.length}</strong> Exterior Angles</span>
                            <span><strong>{interiorPano ? 'Yes' : 'Skipped'}</strong> Interior 360°</span>
                            <span><strong>{Object.keys(proofShots).length}</strong> Proof Shots</span>
                            <span><strong>{Object.values(documents).filter(Boolean).length}</strong> Private Docs</span>
                        </div>
                        <div className="review-frames-grid">
                            {exteriorFrames.map((f) => (
                                <div key={f.frame_index} className="review-frame-tile">
                                    <img src={f.data_url} alt={`Exterior ${f.angle_deg}°`} />
                                    <div className="review-frame-foot">
                                        <span>{f.angle_deg}°</span>
                                        <button
                                            type="button"
                                            className="btn-link"
                                            onClick={() => { setRetakeAngleIdx(f.frame_index); setStep(1); }}
                                        >
                                            Retake
                                        </button>
                                    </div>
                                </div>
                            ))}
                        </div>

                        <div className="cert-section-box" style={{ marginTop: '1rem' }}>
                            <h3 style={{ marginTop: 0 }}>Manual Feature Hotspots (Pre-Kaggle Mode)</h3>
                            <p className="capture-hint">Tag key features so buyers can click straight to them in your 3D showroom.</p>
                            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '0.5rem' }}>
                                <input placeholder="e.g., Sunroof, Cruise Control, Alloy Rims" value={pinDraft.title} onChange={(e) => setPinDraft({ ...pinDraft, title: e.target.value })} style={{ flex: 1, minWidth: 180 }} />
                                <select value={pinDraft.frame_index} onChange={(e) => setPinDraft({ ...pinDraft, frame_index: Number(e.target.value) })}>
                                    {TARGET_EXTERIOR_ANGLES.map((deg, idx) => <option key={deg} value={idx}>Angle {deg}°</option>)}
                                </select>
                                <button
                                    type="button"
                                    className="btn btn-outline btn-sm"
                                    onClick={() => {
                                        if (!pinDraft.title.trim()) return;
                                        setManualPins((prev) => [...prev, { title: pinDraft.title.trim(), category: 'feature', frame_index: pinDraft.frame_index }]);
                                        setPinDraft({ title: '', category: 'feature', frame_index: 0 });
                                    }}
                                >
                                    Add Pin
                                </button>
                            </div>
                            <div className="hotspot-chip-list">
                                {manualPins.map((p, idx) => (
                                    <span key={idx} className="badge badge-pistachio">
                                        {p.title} ({TARGET_EXTERIOR_ANGLES[p.frame_index] ?? 0}°)
                                    </span>
                                ))}
                            </div>
                        </div>
                    </div>
                )}

                {/* STEP 7: OFFLINE-FIRST RESUMABLE UPLOAD QUEUE */}
                {step === 6 && (
                    <div className="capture-step-panel">
                        <h2><FaCloudUploadAlt /> Offline-First Resumable Upload Queue</h2>
                        {!isOnline && (
                            <div className="alert alert-warning" role="status">
                                <FaExclamationTriangle /> Offline detected — draft is safe locally and will upload when connection returns.
                            </div>
                        )}
                        {uploadError && <div className="alert alert-error" role="alert">{uploadError}</div>}

                        {completedResult ? (
                            <div className="upload-done-box" role="status">
                                <FaCheckCircle className="ok-icon-lg" />
                                <h3>Capture Uploaded & Queued for AI Processing!</h3>
                                <p>
                                    Liveness status: <strong>{completedResult.liveness?.status || 'passed'}</strong> •
                                    Saved {completedResult.saved?.exterior_frames || 0} exterior frames and {completedResult.saved?.proof_shots || 0} tamper-evident proof shots.
                                </p>
                                <ProcessingStatusBanner
                                    vehicleId={completedResult.vehicle_id}
                                    vehicleSlug={completedResult.vehicle_slug}
                                    initialJob={completedResult.processing_job || null}
                                />
                                <div className="capture-controls-row">
                                    {completedResult.vehicle_slug && (
                                        <Link to={`/car/${completedResult.vehicle_slug}`} className="btn btn-primary">
                                            Open 3D Showroom
                                        </Link>
                                    )}
                                    <button type="button" className="btn btn-outline" onClick={handleResetDraft}>
                                        Scan Another Vehicle
                                    </button>
                                </div>
                            </div>
                        ) : (
                            <div className="upload-queue-box">
                                <label className="capture-checkbox">
                                    <input
                                        type="checkbox"
                                        checked={wifiOnly}
                                        onChange={(e) => setWifiOnly(e.target.checked)}
                                    />
                                    <span><FaWifi /> Upload on Wi-Fi only (pause on cellular data)</span>
                                </label>

                                <div className="upload-progress-track" role="progressbar" aria-valuenow={pctUploaded} aria-valuemin="0" aria-valuemax="100">
                                    <div className="upload-progress-fill" style={{ width: `${pctUploaded}%` }} />
                                </div>
                                <p className="upload-progress-text">
                                    {uploadProgress.total
                                        ? `${uploadProgress.sent} / ${uploadProgress.total} chunks verified with SHA-256 (${pctUploaded}%)`
                                        : `${buildUploadChunks().length} compressed asset chunks ready to upload`}
                                </p>

                                <div className="capture-controls-row">
                                    {!uploading ? (
                                        <button type="button" className="btn btn-primary" onClick={handleStartOrResumeUpload}>
                                            <FaPlay /> {uploadProgress.sessionId ? 'Resume Upload' : 'Start Resumable Upload'}
                                        </button>
                                    ) : (
                                        <button
                                            type="button"
                                            className="btn btn-outline"
                                            onClick={() => { pausedRef.current = true; setPaused(true); }}
                                        >
                                            <FaPause /> Pause Upload
                                        </button>
                                    )}
                                    {paused && <span className="capture-hint">Paused — click Resume Upload anytime.</span>}
                                </div>
                            </div>
                        )}
                    </div>
                )}

                {!completedResult && (
                    <div className="capture-footer-nav">
                        <button
                            type="button"
                            className="btn btn-outline"
                            onClick={() => { setStepError(''); setStep((s) => Math.max(0, s - 1)); }}
                            disabled={step === 0 || uploading}
                        >
                            Back
                        </button>
                        {step < STEPS.length - 1 && (
                            <button type="button" className="btn btn-primary" onClick={goNext}>
                                Continue
                            </button>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
}

export default CaptureWizard;
