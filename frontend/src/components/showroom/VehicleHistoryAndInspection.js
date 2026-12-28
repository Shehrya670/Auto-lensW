import React, { useEffect, useState } from 'react';
import {
    FaBatteryThreeQuarters, FaCheckCircle, FaClipboardCheck, FaExclamationTriangle,
    FaHistory, FaImages, FaPlus, FaWrench,
} from 'react-icons/fa';
import api from '../../api';
import { useAuth } from '../../context/AuthContext';
import { formatPKR } from '../../lib/format';

const PANELS = ['hood', 'roof', 'trunk', 'front_bumper', 'rear_bumper', 'front_left_door', 'front_right_door'];
const PAINT_STATES = ['genuine', 'repainted', 'putty', 'replaced'];
const PAINT_COLORS = { genuine: '#C5E8B7', repainted: '#FDE68A', putty: '#FDBA74', replaced: '#FCA5A5' };

/** Simple inline SVG polyline chart for Odometer Consistency or Price History. */
function MiniLineChart({ points = [], valueKey, label, color = '#183D35', flagKey }) {
    if (!points || points.length < 2) return null;
    const vals = points.map((p) => Number(p[valueKey]) || 0);
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    const span = Math.max(1, max - min);
    const W = 320;
    const H = 80;
    const coords = points.map((p, i) => ({
        x: 16 + (i / (points.length - 1)) * (W - 32),
        y: H - 14 - (((Number(p[valueKey]) || 0) - min) / span) * (H - 28),
        flagged: flagKey ? Boolean(p[flagKey]) : false,
        val: Number(p[valueKey]) || 0,
    }));
    const d = coords.map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(' ');
    return (
        <figure style={{ margin: '0.5rem 0', padding: '0.5rem', background: '#F7F8F4', borderRadius: '8px' }}>
            <figcaption style={{ fontSize: '0.78rem', color: '#4d6058', marginBottom: '0.25rem' }}>{label}</figcaption>
            <svg viewBox={`0 0 ${W} ${H}`} width="100%" height="84" role="img" aria-label={label}>
                <path d={d} fill="none" stroke={color} strokeWidth="2.5" strokeLinejoin="round" />
                {coords.map((c, i) => (
                    <circle key={i} cx={c.x} cy={c.y} r={c.flagged ? 5 : 3.5} fill={c.flagged ? '#B42318' : color} />
                ))}
            </svg>
        </figure>
    );
}

/** Interactive top-down SVG paint-depth panel map (FR-INS-02). */
function PaintGaugeMap({ paintMap = {}, editable = false, onCyclePanel }) {
    const rects = [
        ['front_bumper', 40, 6, 80, 18, 'F. Bumper'],
        ['hood', 42, 27, 76, 42, 'Hood'],
        ['front_left_door', 14, 72, 24, 46, 'FL'],
        ['roof', 42, 72, 76, 56, 'Roof'],
        ['front_right_door', 122, 72, 24, 46, 'FR'],
        ['trunk', 42, 132, 76, 36, 'Trunk'],
        ['rear_bumper', 40, 172, 80, 18, 'R. Bumper'],
    ];
    return (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '1rem', alignItems: 'center', marginTop: '0.5rem' }}>
            <svg width="160" height="196" viewBox="0 0 160 196" role="img" aria-label="Paint depth panel map">
                {rects.map(([key, x, y, w, h, lbl]) => {
                    const state = paintMap[key] || 'genuine';
                    const fill = PAINT_COLORS[state] || '#e2e8e0';
                    return (
                        <g
                            key={key}
                            style={{ cursor: editable ? 'pointer' : 'default' }}
                            onClick={() => editable && onCyclePanel && onCyclePanel(key)}
                        >
                            <rect x={x} y={y} width={w} height={h} rx="5" fill={fill} stroke="#183D35" strokeWidth="1.2" />
                            <text x={x + w / 2} y={y + h / 2 + 3} textAnchor="middle" fontSize="9" fill="#183D35" fontWeight="600">
                                {lbl}
                            </text>
                        </g>
                    );
                })}
            </svg>
            <div style={{ display: 'grid', gap: '0.3rem', fontSize: '0.8rem' }}>
                {PAINT_STATES.map((st) => (
                    <div key={st} style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                        <span style={{ width: 12, height: 12, borderRadius: 3, background: PAINT_COLORS[st], border: '1px solid #183D35', display: 'inline-block' }} />
                        <span style={{ textTransform: 'capitalize' }}>{st}</span>
                    </div>
                ))}
                {editable && <span className="capture-hint">Click any panel to cycle state</span>}
            </div>
        </div>
    );
}

/**
 * Vehicle History Timeline, Charts, Maintenance Form, 200-pt Inspection Form + Paint Map,
 * Edit Audit Trail & Chassis Photo Archive (FR-HIST / FR-INS / FR-PRICE / FR-DOC-08).
 */
function VehicleHistoryAndInspection({ vehicle }) {
    const auth = useAuth();
    const user = auth?.user || null;
    const [history, setHistory] = useState(null);
    const [inspection, setInspection] = useState(null);
    const [archive, setArchive] = useState(null);

    const [maintOpen, setMaintOpen] = useState(false);
    const [maintForm, setMaintForm] = useState({ service_date: new Date().toISOString().slice(0, 10), mileage_km: '', category: 'Oil Change', notes: '' });
    const [inspOpen, setInspOpen] = useState(false);
    const [inspForm, setInspForm] = useState({ overall_score: '9.0', tire_condition: 'good', hybrid_soh_pct: '', summary_notes: '' });
    const [draftPaint, setDraftPaint] = useState({});
    const [msg, setMsg] = useState('');

    const reload = () => {
        if (!vehicle?.id) return;
        api.get(`/v2/vehicles/${vehicle.id}/history`).then((r) => setHistory(r.data)).catch(() => {});
        api.get(`/v2/vehicles/${vehicle.id}/inspection`).then((r) => setInspection(r.data?.report || null)).catch(() => {});
        api.get(`/v2/vehicles/${vehicle.id}/archive`).then((r) => setArchive(r.data)).catch(() => {});
    };

    useEffect(() => {
        if (!vehicle?.id) return undefined;
        let alive = true;
        api.get(`/v2/vehicles/${vehicle.id}/history`).then((r) => { if (alive) setHistory(r.data); }).catch(() => {});
        api.get(`/v2/vehicles/${vehicle.id}/inspection`).then((r) => { if (alive) setInspection(r.data?.report || null); }).catch(() => {});
        api.get(`/v2/vehicles/${vehicle.id}/archive`).then((r) => { if (alive) setArchive(r.data); }).catch(() => {});
        return () => { alive = false; };
    }, [vehicle?.id]);

    const cyclePanel = (key) => {
        setDraftPaint((prev) => {
            const cur = prev[key] || 'genuine';
            const next = PAINT_STATES[(PAINT_STATES.indexOf(cur) + 1) % PAINT_STATES.length];
            return { ...prev, [key]: next };
        });
    };

    const submitMaint = async (e) => {
        e.preventDefault();
        setMsg('');
        try {
            await api.post(`/v2/vehicles/${vehicle.id}/maintenance`, {
                service_date: maintForm.service_date,
                mileage_km: maintForm.mileage_km ? Number(maintForm.mileage_km) : null,
                category: maintForm.category,
                notes: maintForm.notes || undefined,
            });
            setMsg('Maintenance receipt logged (Owner-Uploaded).');
            setMaintOpen(false);
            reload();
        } catch (err) {
            setMsg(err.response?.data?.error || 'Only the listing owner can add maintenance logs.');
        }
    };

    const submitInspection = async (e) => {
        e.preventDefault();
        setMsg('');
        try {
            await api.post(`/v2/vehicles/${vehicle.id}/inspection`, {
                overall_score: Number(inspForm.overall_score),
                tire_condition: inspForm.tire_condition,
                hybrid_soh_pct: inspForm.hybrid_soh_pct ? Number(inspForm.hybrid_soh_pct) : null,
                paint_map_json: draftPaint,
                summary_notes: inspForm.summary_notes || undefined,
            });
            setMsg('200-pt inspection report & paint gauge saved.');
            setInspOpen(false);
            reload();
        } catch (err) {
            setMsg(err.response?.data?.error || 'Could not save inspection report.');
        }
    };

    const paintMap = inspection?.paint_map_json || vehicle?.paint_map_json || {};
    const hybridSoh = inspection?.hybrid_soh_pct ?? vehicle?.hybrid_soh_pct ?? null;
    const inspScore = inspection?.overall_score ?? vehicle?.inspection_score ?? null;
    const canEdit = Boolean(user && (user.user_type === 'admin' || user.user_type === 'dealer' || user.user_type === 'seller'));

    return (
        <section className="hotspot-tray" style={{ marginTop: '1rem' }} aria-label="Vehicle history and physical inspection">
            {msg && <div className="alert alert-info" role="status" style={{ marginBottom: '0.65rem' }}>{msg}</div>}

            <div className="hotspot-group">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.4rem' }}>
                    <h3 style={{ margin: 0 }}><FaHistory aria-hidden="true" /> Vehicle History &amp; Price Timeline</h3>
                    {canEdit && (
                        <button type="button" className="btn btn-outline btn-sm" onClick={() => setMaintOpen((v) => !v)}>
                            <FaWrench aria-hidden="true" /> Add Service Log
                        </button>
                    )}
                </div>

                <div className="showroom-badges" style={{ margin: '0.5rem 0' }}>
                    {vehicle?.days_on_market != null && (
                        <span className="badge badge-tint">{vehicle.days_on_market} day{vehicle.days_on_market === 1 ? '' : 's'} on market</span>
                    )}
                    {vehicle?.owner_count && (
                        <span className="badge badge-tint">{vehicle.owner_count} owner{vehicle.owner_count === 1 ? '' : 's'}</span>
                    )}
                    {vehicle?.usage_declaration && (
                        <span className="badge badge-tint" style={{ textTransform: 'capitalize' }}>
                            {String(vehicle.usage_declaration).replace(/_/g, ' ')}
                        </span>
                    )}
                    {history?.rollback_detected && (
                        <span className="badge badge-danger"><FaExclamationTriangle aria-hidden="true" /> Odometer Rollback Flag</span>
                    )}
                    {archive?.duplicate_frame_alerts?.length > 0 && (
                        <span className="badge badge-danger"><FaExclamationTriangle aria-hidden="true" /> Duplicate Photo Alert</span>
                    )}
                </div>

                <MiniLineChart points={history?.odometer_graph || []} valueKey="mileage_km" label="Odometer Consistency Graph (km)" flagKey="rollback_flag" />
                <MiniLineChart points={[...(history?.price_history || [])].reverse()} valueKey="new_price" label="Price History Trend (PKR)" color="#2D6A4F" />

                {maintOpen && (
                    <form onSubmit={submitMaint} className="cert-section-box" style={{ display: 'grid', gap: '0.45rem', marginBottom: '0.6rem' }}>
                        <div className="capture-form-grid">
                            <input type="date" value={maintForm.service_date} onChange={(e) => setMaintForm({ ...maintForm, service_date: e.target.value })} required />
                            <input type="number" placeholder="Mileage km" value={maintForm.mileage_km} onChange={(e) => setMaintForm({ ...maintForm, mileage_km: e.target.value })} />
                            <input placeholder="Service (e.g., Hybrid Battery)" value={maintForm.category} onChange={(e) => setMaintForm({ ...maintForm, category: e.target.value })} required />
                            <input placeholder="Notes" value={maintForm.notes} onChange={(e) => setMaintForm({ ...maintForm, notes: e.target.value })} />
                        </div>
                        <button type="submit" className="btn btn-primary btn-sm"><FaPlus aria-hidden="true" /> Save Owner Service Log</button>
                    </form>
                )}

                {history?.price_history?.length > 0 && (
                    <ul className="verify-check-list" style={{ marginBottom: '0.55rem' }}>
                        {history.price_history.map((p, i) => (
                            <li key={i}>
                                <FaCheckCircle aria-hidden="true" />
                                <span>
                                    Price updated: <strong>{formatPKR(p.old_price)}</strong> → <strong>{formatPKR(p.new_price)}</strong>
                                    {p.drop_pct > 0 && <span className="badge badge-pistachio" style={{ marginLeft: '0.4rem' }}>-{p.drop_pct}% DROP</span>}
                                </span>
                            </li>
                        ))}
                    </ul>
                )}

                {history?.events?.length > 0 ? (
                    <ul className="verify-check-list">
                        {history.events.map((ev) => (
                            <li key={ev.id}>
                                <FaCheckCircle aria-hidden="true" />
                                <span>
                                    <strong>{ev.title}</strong>
                                    {ev.event_date ? ` (${String(ev.event_date).slice(0, 10)})` : ''}
                                    {ev.mileage_km != null ? ` · ${Number(ev.mileage_km).toLocaleString('en-US')} km` : ''}
                                </span>
                            </li>
                        ))}
                    </ul>
                ) : (
                    <p className="capture-hint">
                        Chronological timeline builds automatically from JDM auction, Excise registration, scans &amp; owner maintenance receipts.
                    </p>
                )}

                {history?.maintenance_logs?.length > 0 && (
                    <ul className="verify-check-list" style={{ marginTop: '0.5rem' }}>
                        {history.maintenance_logs.map((m) => (
                            <li key={m.id}>
                                <FaWrench aria-hidden="true" />
                                <span>
                                    <strong>{m.category}</strong> ({String(m.service_date).slice(0, 10)})
                                    <span className={`badge ${m.verified ? 'badge-pistachio' : 'badge-tint'}`} style={{ marginLeft: '0.4rem' }}>
                                        {m.verified ? 'Verified' : 'Owner-Uploaded'}
                                    </span>
                                </span>
                            </li>
                        ))}
                    </ul>
                )}

                {history?.edit_audit?.length > 0 && (
                    <div style={{ marginTop: '0.6rem', fontSize: '0.82rem', color: '#4d6058' }}>
                        <strong>Post-Publish Edit Audit:</strong>{' '}
                        {history.edit_audit.slice(0, 3).map((a, i) => (
                            <span key={i} className={`badge ${a.flagged ? 'badge-danger' : 'badge-tint'}`} style={{ marginLeft: '0.3rem' }}>
                                {a.field_name}: {a.old_value} → {a.new_value}
                            </span>
                        ))}
                    </div>
                )}

                {archive?.historical_snapshots?.length > 0 && (
                    <div style={{ marginTop: '0.7rem' }}>
                        <h4 style={{ margin: '0 0 0.35rem', fontSize: '0.86rem' }}><FaImages aria-hidden="true" /> Historical Chassis Photo Archive</h4>
                        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                            {archive.historical_snapshots.map((s) => (
                                <span key={s.id} className="badge badge-tint">
                                    {String(s.captured_at).slice(0, 10)} · {s.mileage_km ? `${s.mileage_km} km` : '—'}
                                </span>
                            ))}
                        </div>
                    </div>
                )}
            </div>

            <div className="hotspot-group">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.4rem' }}>
                    <h3 style={{ margin: 0 }}><FaClipboardCheck aria-hidden="true" /> 200-Point Physical Inspection &amp; Paint Gauge</h3>
                    {canEdit && (
                        <button type="button" className="btn btn-outline btn-sm" onClick={() => { setDraftPaint({ ...paintMap }); setInspOpen((v) => !v); }}>
                            {inspOpen ? 'Close Form' : 'Attach Report'}
                        </button>
                    )}
                </div>

                {inspScore !== null ? (
                    <div className="showroom-badges" style={{ margin: '0.45rem 0' }}>
                        <span className="badge badge-pistachio">Physical Score: {inspScore}/10</span>
                        {hybridSoh !== null && (
                            <span className="badge badge-forest"><FaBatteryThreeQuarters aria-hidden="true" /> Hybrid Battery SOH: {hybridSoh}%</span>
                        )}
                        {inspection?.tire_condition && (
                            <span className="badge badge-tint" style={{ textTransform: 'capitalize' }}>Tires: {inspection.tire_condition.replace(/_/g, ' ')}</span>
                        )}
                    </div>
                ) : (
                    <p className="capture-hint">
                        No physical 200-pt mechanic report attached yet. Buyers can click <strong>Book Test Drive / Inspection</strong> to request one.
                    </p>
                )}

                {inspOpen ? (
                    <form onSubmit={submitInspection} className="cert-section-box" style={{ display: 'grid', gap: '0.5rem' }}>
                        <div className="capture-form-grid">
                            <label className="field"><span>Overall Score (0–10)</span><input type="number" step="0.1" min="0" max="10" value={inspForm.overall_score} onChange={(e) => setInspForm({ ...inspForm, overall_score: e.target.value })} required /></label>
                            <label className="field"><span>Tire Tread Condition</span>
                                <select value={inspForm.tire_condition} onChange={(e) => setInspForm({ ...inspForm, tire_condition: e.target.value })}>
                                    <option value="good">Good</option>
                                    <option value="moderate">Moderate</option>
                                    <option value="replace_soon">Replace Soon</option>
                                </select>
                            </label>
                            <label className="field"><span>Hybrid Battery SOH %</span><input type="number" min="0" max="100" placeholder="Optional" value={inspForm.hybrid_soh_pct} onChange={(e) => setInspForm({ ...inspForm, hybrid_soh_pct: e.target.value })} /></label>
                            <label className="field"><span>Summary Notes</span><input placeholder="Suspension tight, seals original" value={inspForm.summary_notes} onChange={(e) => setInspForm({ ...inspForm, summary_notes: e.target.value })} /></label>
                        </div>
                        <PaintGaugeMap paintMap={draftPaint} editable onCyclePanel={cyclePanel} />
                        <button type="submit" className="btn btn-primary btn-sm">Save 200-Pt Report</button>
                    </form>
                ) : Object.keys(paintMap).length > 0 ? (
                    <>
                        <PaintGaugeMap paintMap={paintMap} />
                        <div className="hotspot-chip-list" style={{ marginTop: '0.4rem' }}>
                            {PANELS.filter((k) => paintMap[k]).map((k) => (
                                <span key={k} className="badge badge-tint" style={{ textTransform: 'capitalize' }}>
                                    {k.replace(/_/g, ' ')}: {paintMap[k]}
                                </span>
                            ))}
                        </div>
                    </>
                ) : null}
            </div>
        </section>
    );
}

export default VehicleHistoryAndInspection;
