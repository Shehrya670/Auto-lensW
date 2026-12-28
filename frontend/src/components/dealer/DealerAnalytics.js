import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../../api';
import DealerLayout from './DealerLayout';
import { formatPKR } from '../../lib/format';

function DealerAnalytics() {
    const [data, setData] = useState(null);
    const [stats, setStats] = useState(null);
    const [telemetry, setTelemetry] = useState(null);
    const [range, setRange] = useState('30d');
    const [error, setError] = useState(false);

    useEffect(() => {
        api.get('/dealer/analytics').then((r) => setData(r.data)).catch(() => setError(true));
        api.get('/dealer/stats').then((r) => setStats(r.data.stats)).catch(() => setError(true));
    }, []);

    useEffect(() => {
        api.get('/dealer/telemetry', { params: { range } })
            .then((r) => setTelemetry(r.data))
            .catch(() => {});
    }, [range]);

    const tiles = stats ? [
        [(stats.total_views || 0).toLocaleString('en-US'), 'Total 3D views', 'all time'],
        [stats.whatsapp_leads || 0, 'WhatsApp leads', 'all time'],
        [stats.active_listings || 0, 'Active 3D listings', 'live now'],
        [stats.aging_30d || 0, 'Aging >30 days', 'needs price review'],
    ] : null;

    return (
        <DealerLayout title="Analytics" subtitle="How buyers inspect and convert on your 3D showrooms.">
            {error && <div className="alert alert-error" role="alert">Analytics couldn’t be loaded. Please refresh.</div>}
            <div className="stat-tiles">
                {tiles ? tiles.map(([v, l, hint]) => (
                    <div className="stat-tile static" key={l}>
                        <span className="stat-num">{v}</span>
                        <span className="stat-label">{l}</span>
                        <span className="stat-hint">{hint}</span>
                    </div>
                )) : Array.from({ length: 4 }, (_, i) => <div key={i} className="skeleton" style={{ height: 92 }} />)}
            </div>

            {data?.aging_alerts?.length > 0 && (
                <section className="dash-section" style={{ marginTop: '1.75rem' }}>
                    <div className="dash-section-head"><h2>Inventory Aging Alerts (&gt;30 Days)</h2></div>
                    <div className="table-card"><div className="table-scroll">
                        <table className="data-table">
                            <thead><tr><th scope="col">Vehicle</th><th scope="col">Asking Price</th><th scope="col">Days on Market</th></tr></thead>
                            <tbody>
                                {data.aging_alerts.map((v) => (
                                    <tr key={v.id}>
                                        <td><Link to={`/car/${v.slug}`}>{v.title}</Link></td>
                                        <td>{formatPKR(v.asking_price)}</td>
                                        <td><span className="badge badge-danger">{v.days_on_market} days</span></td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div></div>
                </section>
            )}

            {data && (
                <section className="dash-section" style={{ marginTop: '2rem' }}>
                    <div className="dash-section-head"><h2>Top 3D Vehicles</h2></div>
                    {(data.top_vehicles || []).length === 0 ? (
                        <div className="empty-state compact"><h3>No 3D listings yet</h3><p>Scan and publish vehicles to start collecting buyer telemetry.</p></div>
                    ) : (
                        <div className="table-card"><div className="table-scroll">
                            <table className="data-table">
                                <thead>
                                    <tr>
                                        <th scope="col">Vehicle</th>
                                        <th scope="col">Status</th>
                                        <th scope="col">Price</th>
                                        <th scope="col">3D Views</th>
                                        <th scope="col">WA Clicks</th>
                                        <th scope="col">Days Live</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {data.top_vehicles.map((v) => (
                                        <tr key={v.id || v.slug}>
                                            <td><Link to={`/car/${v.slug}`}>{v.title}</Link></td>
                                            <td>{v.status}</td>
                                            <td>{formatPKR(v.asking_price)}</td>
                                            <td>{v.view_count || 0}</td>
                                            <td>{v.whatsapp_click_count || 0}</td>
                                            <td>{v.days_on_market ?? 0}d</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div></div>
                    )}
                </section>
            )}

            {telemetry?.summary && (
                <section className="dash-section" style={{ marginTop: '2rem' }} aria-label="3D Showroom Engagement Telemetry">
                    <div className="dash-section-head">
                        <h2>3D Showroom Buyer Telemetry</h2>
                        <div className="voiceover-lang-toggle" role="group" aria-label="Telemetry time range">
                            {['7d', '30d', '90d'].map((r) => (
                                <button key={r} type="button" className={`lang-btn${range === r ? ' active' : ''}`} onClick={() => setRange(r)}>
                                    {r}
                                </button>
                            ))}
                        </div>
                    </div>
                    <div className="stat-tiles">
                        <div className="stat-tile static"><span className="stat-num">{telemetry.summary.total_views}</span><span className="stat-label">3D Showroom Views</span><span className="stat-hint">last {range}</span></div>
                        <div className="stat-tile static"><span className="stat-num">{telemetry.summary.avg_dwell_sec}s</span><span className="stat-label">Avg. 3D Dwell Time</span><span className="stat-hint">inspection duration</span></div>
                        <div className="stat-tile static"><span className="stat-num">{telemetry.summary.interior_toggle_rate_pct}%</span><span className="stat-label">Interior 360° Rate</span><span className="stat-hint">cabin views</span></div>
                        <div className="stat-tile static"><span className="stat-num">{telemetry.summary.whatsapp_clicks} ({telemetry.summary.whatsapp_conversion_pct}%)</span><span className="stat-label">WhatsApp Clicks</span><span className="stat-hint">direct buyer leads</span></div>
                    </div>
                    {telemetry.views_by_source?.length > 0 && (
                        <div className="table-card" style={{ marginTop: '0.85rem' }}>
                            <table className="data-table">
                                <thead><tr><th scope="col">Traffic Source</th><th scope="col">3D Views</th></tr></thead>
                                <tbody>
                                    {telemetry.views_by_source.map((s) => (
                                        <tr key={s.source}><td style={{ textTransform: 'capitalize' }}>{s.source}</td><td>{s.views}</td></tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </section>
            )}
        </DealerLayout>
    );
}

export default DealerAnalytics;
