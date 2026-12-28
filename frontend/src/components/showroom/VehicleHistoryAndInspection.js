import React, { useEffect, useState } from 'react';
import { FaBatteryThreeQuarters, FaCheckCircle, FaClipboardCheck, FaExclamationTriangle, FaHistory } from 'react-icons/fa';
import api from '../../api';
import { formatPKR } from '../../lib/format';

const PANELS = ['hood', 'roof', 'trunk', 'front_bumper', 'rear_bumper', 'front_left_door', 'front_right_door'];

/**
 * Vehicle History Timeline, Odometer Consistency Check, Price History &
 * Optional 200-Point Physical Inspection + Paint Gauge + Hybrid Battery SOH %
 * (CARFAX, carVertical, CarGurus, PakWheels, UVeye benchmarks — FR-HIST / FR-INS / FR-PRICE).
 */
function VehicleHistoryAndInspection({ vehicle }) {
    const [history, setHistory] = useState(null);
    const [inspection, setInspection] = useState(null);

    useEffect(() => {
        if (!vehicle?.id) return undefined;
        let alive = true;
        api.get(`/v2/vehicles/${vehicle.id}/history`).then((r) => { if (alive) setHistory(r.data); }).catch(() => {});
        api.get(`/v2/vehicles/${vehicle.id}/inspection`).then((r) => { if (alive) setInspection(r.data?.report || null); }).catch(() => {});
        return () => { alive = false; };
    }, [vehicle?.id]);

    const paintMap = inspection?.paint_map_json || vehicle?.paint_map_json || {};
    const hybridSoh = inspection?.hybrid_soh_pct ?? vehicle?.hybrid_soh_pct ?? null;
    const inspScore = inspection?.overall_score ?? vehicle?.inspection_score ?? null;

    return (
        <section className="hotspot-tray" style={{ marginTop: '1rem' }} aria-label="Vehicle history and physical inspection">
            <div className="hotspot-group">
                <h3><FaHistory aria-hidden="true" /> Vehicle History &amp; Price Timeline</h3>
                <div className="showroom-badges" style={{ marginBottom: '0.55rem' }}>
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
                </div>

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
            </div>

            <div className="hotspot-group">
                <h3><FaClipboardCheck aria-hidden="true" /> 200-Point Physical Inspection &amp; Paint Gauge</h3>
                {inspScore !== null ? (
                    <div className="showroom-badges" style={{ marginBottom: '0.45rem' }}>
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

                {Object.keys(paintMap).length > 0 && (
                    <div className="hotspot-chip-list">
                        {PANELS.filter((k) => paintMap[k]).map((k) => (
                            <span key={k} className="badge badge-tint" style={{ textTransform: 'capitalize' }}>
                                {k.replace(/_/g, ' ')}: {paintMap[k]}
                            </span>
                        ))}
                    </div>
                )}
            </div>
        </section>
    );
}

export default VehicleHistoryAndInspection;
