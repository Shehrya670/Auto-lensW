import React, { useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import {
    FaWhatsapp, FaPhoneAlt, FaShareAlt, FaShieldAlt,
    FaMapMarkerAlt, FaTachometerAlt, FaCog, FaGasPump, FaCalendarAlt,
    FaStar, FaCar, FaEye, FaStore, FaUser, FaInfoCircle,
} from 'react-icons/fa';
import api from '../../api';
import { formatPKR, formatLakh } from '../../lib/format';
import Dual3DStage from './Dual3DStage';
import InteriorPanorama from './InteriorPanorama';
import ShareKitModal from './ShareKitModal';
import ConditionMapPanel from './ConditionMapPanel';
import VoiceoverPlayer from './VoiceoverPlayer';
import VerificationCertificateModal from './VerificationCertificateModal';
import OnRoadCostEstimator from './OnRoadCostEstimator';

const VERIFY_LABELS = {
    verified: { text: 'AutoLens Verified', cls: 'badge-pistachio' },
    partially_verified: { text: 'Partially Verified', cls: 'badge-tint' },
    under_review: { text: 'Verification Under Review', cls: 'badge-tint' },
    flagged: { text: 'Flagged for Review', cls: 'badge-danger' },
    unverified: { text: 'Unverified', cls: 'badge-tint' },
};

const SOURCES = new Set(['whatsapp', 'marketplace', 'storefront', 'embed', 'direct']);

function ShowroomPlayer({ embedMode = false }) {
    const { slug } = useParams();
    const [searchParams] = useSearchParams();
    const rawSrc = (searchParams.get('src') || '').toLowerCase();
    const source = embedMode ? 'embed' : (SOURCES.has(rawSrc) ? rawSrc : 'direct');

    const [data, setData] = useState(null);
    const [status, setStatus] = useState('loading');
    const [error, setError] = useState('');
    const [viewMode, setViewMode] = useState('exterior');
    const [activeHotspot, setActiveHotspot] = useState(null);
    const [showConditionPins, setShowConditionPins] = useState(false);
    const [activeDefect, setActiveDefect] = useState(null);
    const [tourFrameIndex, setTourFrameIndex] = useState(null);
    const [cameraYielded, setCameraYielded] = useState(false);
    const [shareOpen, setShareOpen] = useState(false);
    const [verifyOpen, setVerifyOpen] = useState(false);
    const enteredAtRef = useRef(Date.now());

    const sendTelemetry = (eventType, extra = {}) => {
        if (!slug) return;
        api.post(`/showroom/${slug}/telemetry`, {
            event_type: eventType,
            source,
            ...extra,
        }).catch(() => {});
    };

    useEffect(() => {
        let alive = true;
        enteredAtRef.current = Date.now();
        setStatus('loading');
        setViewMode('exterior');
        setActiveHotspot(null);

        api.get(`/showroom/${slug}`)
            .then((res) => {
                if (!alive) return;
                setData(res.data);
                setStatus('ready');
                api.post(`/showroom/${slug}/telemetry`, { event_type: 'view', source }).catch(() => {});
            })
            .catch((err) => {
                if (!alive) return;
                setError(err.response?.data?.error || 'This 3D showroom could not be loaded.');
                setStatus('error');
            });

        return () => {
            alive = false;
            const sec = Math.round((Date.now() - enteredAtRef.current) / 1000);
            if (sec >= 2) {
                api.post(`/showroom/${slug}/telemetry`, {
                    event_type: 'dwell',
                    source,
                    duration_sec: Math.min(7200, sec),
                }).catch(() => {});
            }
        };
    }, [slug, source]);

    const handleToggleInterior = () => {
        setViewMode('interior');
        setActiveHotspot(null);
        sendTelemetry('interior_toggle');
    };

    const handleSelectHotspot = (hotspot) => {
        if (hotspot) {
            setViewMode('exterior');
            setActiveDefect(null);
            setActiveHotspot(hotspot);
            sendTelemetry('hotspot_click', { hotspot_id: hotspot.id });
        } else {
            setActiveHotspot(null);
        }
    };

    const handleSelectDefect = (defect) => {
        if (defect) {
            setViewMode('exterior');
            setActiveHotspot(null);
            setShowConditionPins(true);
            setActiveDefect(defect);
        } else {
            setActiveDefect(null);
        }
    };

    if (status === 'loading') {
        return (
            <div className={`showroom-page${embedMode ? ' embed' : ''}`}>
                <div className="container">
                    <div className="loading-center" style={{ minHeight: '50vh' }}>
                        <div className="spinner" role="status" aria-label="Loading 3D showroom" />
                    </div>
                </div>
            </div>
        );
    }

    if (status === 'error' || !data) {
        return (
            <div className={`showroom-page${embedMode ? ' embed' : ''}`}>
                <div className="container">
                    <div className="empty-state" role="alert">
                        <h2>3D Showroom unavailable</h2>
                        <p>{error}</p>
                        <Link to="/cars" className="btn btn-primary">Browse verified vehicles</Link>
                    </div>
                </div>
            </div>
        );
    }

    const { vehicle, availability, media, model_3d: model3d, hotspots, condition, voiceovers, seller, contact, share, similar } = data;
    const verifyMeta = VERIFY_LABELS[vehicle.verification_status] || VERIFY_LABELS.unverified;

    return (
        <div className={`showroom-page${embedMode ? ' embed' : ''}`}>
            <div className="container">
                {!embedMode && (
                    <nav className="breadcrumb" aria-label="Breadcrumb">
                        <Link to="/">Home</Link>
                        <span>/</span>
                        <Link to="/3d-marketplace">3D Marketplace</Link>
                        <span>/</span>
                        <span>{vehicle.title}</span>
                    </nav>
                )}

                {!availability.is_available && (
                    <div className="alert alert-info showroom-status-banner" role="status">
                        <FaInfoCircle aria-hidden="true" />
                        <div>
                            <strong>{availability.banner_title}.</strong> {availability.banner_message}
                        </div>
                    </div>
                )}

                <header className="showroom-header">
                    <div>
                        <div className="showroom-badges">
                            <button
                                type="button"
                                className={`badge ${verifyMeta.cls} badge-btn`}
                                onClick={() => setVerifyOpen(true)}
                            >
                                <FaShieldAlt aria-hidden="true" /> {verifyMeta.text}
                            </button>
                            {vehicle.auction_grade && (
                                <span className="badge badge-forest">JDM Grade {vehicle.auction_grade}</span>
                            )}
                            {vehicle.is_demo && <span className="badge badge-tint">DEMO Showroom</span>}
                            {!availability.is_available && (
                                <span className="badge badge-danger">{availability.status.toUpperCase()}</span>
                            )}
                        </div>
                        <h1 className="showroom-title">{vehicle.title}</h1>
                        <p className="showroom-meta-line">
                            <span><FaMapMarkerAlt aria-hidden="true" /> {vehicle.city}</span>
                            {vehicle.mileage_km != null && (
                                <span><FaTachometerAlt aria-hidden="true" /> {vehicle.mileage_km.toLocaleString('en-US')} km</span>
                            )}
                            <span><FaEye aria-hidden="true" /> {vehicle.view_count.toLocaleString('en-US')} views</span>
                        </p>
                    </div>

                    <div className="showroom-price-block">
                        <div className="showroom-price">{formatPKR(vehicle.asking_price)}</div>
                        <div className="showroom-price-lakh">{formatLakh(vehicle.asking_price)}</div>
                    </div>
                </header>

                <div className="showroom-grid">
                    <section className="showroom-viewer-col" aria-label="Interactive 3D vehicle viewer">
                        <div className="view-mode-bar" role="tablist" aria-label="View mode">
                            <button
                                type="button"
                                role="tab"
                                aria-selected={viewMode === 'exterior'}
                                className={`view-mode-tab${viewMode === 'exterior' ? ' active' : ''}`}
                                onClick={() => setViewMode('exterior')}
                            >
                                <FaCar aria-hidden="true" /> Exterior 360° ({media.frame_count} angles)
                            </button>
                            {media.interior && (
                                <button
                                    type="button"
                                    role="tab"
                                    aria-selected={viewMode === 'interior'}
                                    className={`view-mode-tab${viewMode === 'interior' ? ' active' : ''}`}
                                    onClick={handleToggleInterior}
                                >
                                    Interior 360° Cabin
                                </button>
                            )}
                            <button
                                type="button"
                                className="btn btn-outline btn-sm share-trigger-btn"
                                onClick={() => setShareOpen(true)}
                            >
                                <FaShareAlt aria-hidden="true" /> Share / Embed
                            </button>
                        </div>

                        {viewMode === 'interior' && media.interior ? (
                            <InteriorPanorama
                                interior={media.interior}
                                vehicleTitle={vehicle.title}
                                onReturnExterior={() => setViewMode('exterior')}
                            />
                        ) : (
                            <Dual3DStage
                                model3d={model3d}
                                frames={media.frames}
                                hotspots={hotspots.all.filter((h) => h.view_mode === 'exterior')}
                                activeHotspot={activeHotspot}
                                onSelectHotspot={handleSelectHotspot}
                                defects={condition?.defects || []}
                                showDefects={showConditionPins}
                                activeDefect={activeDefect}
                                onSelectDefect={handleSelectDefect}
                                controlledFrameIndex={tourFrameIndex}
                                onManualInteract={() => setCameraYielded(true)}
                                onTelemetry={(ev) => sendTelemetry(ev)}
                                vehicleTitle={vehicle.title}
                            />
                        )}

                        {voiceovers && (voiceovers.en || voiceovers.ur) && (
                            <VoiceoverPlayer
                                voiceovers={voiceovers}
                                cameraYielded={cameraYielded}
                                onCameraCue={(cue) => {
                                    if (cue.view_mode === 'interior' && media.interior) {
                                        setViewMode('interior');
                                    } else {
                                        setViewMode('exterior');
                                        if (typeof cue.frame_index === 'number') setTourFrameIndex(cue.frame_index);
                                    }
                                }}
                                onResumeAutoTour={() => setCameraYielded(false)}
                                onPlayStart={() => sendTelemetry('voiceover_play')}
                            />
                        )}

                        {hotspots.all.length > 0 && (
                            <div className="hotspot-tray">
                                {hotspots.features.length > 0 && (
                                    <div className="hotspot-group">
                                        <h3><FaStar aria-hidden="true" /> Feature Hotspots</h3>
                                        <div className="hotspot-chip-list">
                                            {hotspots.features.map((h) => (
                                                <button
                                                    key={h.id}
                                                    type="button"
                                                    className={`hotspot-chip${activeHotspot?.id === h.id ? ' active' : ''}`}
                                                    onClick={() => handleSelectHotspot(h)}
                                                >
                                                    {h.title}
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                )}

                                {hotspots.proof_shots.length > 0 && (
                                    <div className="hotspot-group">
                                        <h3><FaShieldAlt aria-hidden="true" /> Key Proof Shots</h3>
                                        <div className="hotspot-chip-list">
                                            {hotspots.proof_shots.map((h) => (
                                                <button
                                                    key={h.id}
                                                    type="button"
                                                    className={`hotspot-chip proof${activeHotspot?.id === h.id ? ' active' : ''}`}
                                                    onClick={() => handleSelectHotspot(h)}
                                                >
                                                    {h.title}
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                )}
                            </div>
                        )}

                        {condition && (
                            <ConditionMapPanel
                                condition={condition}
                                showConditionPins={showConditionPins}
                                onTogglePins={() => setShowConditionPins((v) => !v)}
                                activeDefect={activeDefect}
                                onSelectDefect={handleSelectDefect}
                            />
                        )}
                    </section>

                    <aside className="showroom-sidebar">
                        <div className="showroom-card">
                            <h3>{seller.type === 'dealer' ? <><FaStore aria-hidden="true" /> Dealership</> : <><FaUser aria-hidden="true" /> Individual Seller</>}</h3>
                            <p className="seller-card-name">
                                {seller.type === 'dealer' && seller.slug && seller.verification_status === 'verified' ? (
                                    <Link to={`/dealer/${seller.slug}`}>{seller.name}</Link>
                                ) : (
                                    seller.name
                                )}
                            </p>
                            <p className="seller-card-sub">
                                {seller.city}
                                {seller.verification_status === 'verified' ? ' · Verified Dealership' : ''}
                            </p>

                            <div className="showroom-cta-stack">
                                {availability.is_available && contact.can_whatsapp ? (
                                    <a
                                        href={contact.whatsapp_url}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="btn btn-primary btn-full"
                                        onClick={() => sendTelemetry('whatsapp_click')}
                                    >
                                        <FaWhatsapp aria-hidden="true" /> Chat on WhatsApp
                                    </a>
                                ) : availability.is_available && contact.demo_contact_hidden ? (
                                    <div className="alert alert-info" style={{ margin: 0, fontSize: '0.84rem' }}>
                                        DEMO showroom — seller phone and WhatsApp are hidden for illustrative demo data.
                                    </div>
                                ) : (
                                    <button type="button" className="btn btn-outline btn-full" disabled>
                                        {availability.is_available ? 'WhatsApp unavailable' : `Vehicle ${availability.status}`}
                                    </button>
                                )}

                                {availability.is_available && contact.phone && (
                                    <a
                                        href={`tel:${contact.phone.replace(/[^\d+]/g, '')}`}
                                        className="btn btn-outline btn-full"
                                        onClick={() => sendTelemetry('call_click')}
                                    >
                                        <FaPhoneAlt aria-hidden="true" /> Call {contact.phone}
                                    </a>
                                )}

                                <button
                                    type="button"
                                    className="btn btn-outline btn-full"
                                    onClick={() => setShareOpen(true)}
                                >
                                    <FaShareAlt aria-hidden="true" /> Share 3D Showroom Link
                                </button>
                            </div>
                        </div>

                        <div className="showroom-card">
                            <h3>Vehicle Specifications</h3>
                            <dl className="spec-list">
                                <div><dt><FaCalendarAlt aria-hidden="true" /> Year</dt><dd>{vehicle.model_year}</dd></div>
                                <div><dt><FaTachometerAlt aria-hidden="true" /> Mileage</dt><dd>{vehicle.mileage_km != null ? `${vehicle.mileage_km.toLocaleString('en-US')} km` : 'Not provided'}</dd></div>
                                <div><dt><FaCog aria-hidden="true" /> Transmission</dt><dd>{vehicle.transmission?.toUpperCase()}</dd></div>
                                <div><dt><FaGasPump aria-hidden="true" /> Fuel</dt><dd>{vehicle.fuel_type}</dd></div>
                                <div><dt>Engine</dt><dd>{vehicle.engine_cc ? `${vehicle.engine_cc} cc` : 'Not provided'}</dd></div>
                                <div><dt>Color</dt><dd>{vehicle.exterior_color || 'Not provided'}</dd></div>
                                <div><dt>Registration</dt><dd>{vehicle.registration_status === 'unregistered' ? 'Unregistered' : (vehicle.registration_city || 'Registered')}</dd></div>
                                <div><dt>Body Type</dt><dd>{vehicle.body_type}</dd></div>
                            </dl>
                            {vehicle.description && <p className="showroom-desc">{vehicle.description}</p>}
                        </div>

                        {!embedMode && (
                            <OnRoadCostEstimator
                                askingPrice={vehicle.asking_price}
                                engineCc={vehicle.engine_cc}
                                defaultCity={vehicle.registration_city || vehicle.city}
                            />
                        )}
                    </aside>
                </div>

                {!embedMode && similar.length > 0 && (
                    <section className="similar-showrooms" aria-label="Similar 3D vehicles">
                        <h2>Similar 3D Showrooms</h2>
                        <div className="similar-grid">
                            {similar.map((item) => (
                                <Link key={item.id} to={`/car/${item.slug}?src=marketplace`} className="similar-card">
                                    <div className="similar-thumb">
                                        {item.hero_image && <img src={item.hero_image} alt={item.title} />}
                                        <span className="spinner-pill">360°</span>
                                    </div>
                                    <div className="similar-body">
                                        <h4>{item.title}</h4>
                                        <div className="similar-price">{formatPKR(item.asking_price)}</div>
                                        <div className="similar-meta">{item.city}{item.auction_grade ? ` · Grade ${item.auction_grade}` : ''}</div>
                                    </div>
                                </Link>
                            ))}
                        </div>
                    </section>
                )}
            </div>

            <ShareKitModal open={shareOpen} onClose={() => setShareOpen(false)} share={share} vehicleTitle={vehicle.title} />

            <VerificationCertificateModal
                open={verifyOpen}
                onClose={() => setVerifyOpen(false)}
                slug={vehicle.slug}
                fallbackVehicle={vehicle}
                verifyLabel={verifyMeta.text}
            />
        </div>
    );
}

export default ShowroomPlayer;
