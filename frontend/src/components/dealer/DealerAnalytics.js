import React, { useEffect, useState } from 'react';
import api from '../../api';
import DealerLayout from './DealerLayout';

const weekLabel = (iso) => new Date(`${iso}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

/** Single-series column chart (one hue, no legend — the title names it), with per-bar tooltip and a table view. */
function WeeklyEnquiriesChart({ weeks }) {
    const [active, setActive] = useState(null);
    const [asTable, setAsTable] = useState(false);
    const max = Math.max(...weeks.map((w) => w.enquiries));
    const top = Math.max(2, Math.ceil(max / 2) * 2); // even, readable axis maximum
    const ticks = [top, top / 2, 0];

    return (
        <section className="chart-card" aria-labelledby="weekly-title">
            <header className="chart-head">
                <div>
                    <h2 id="weekly-title">Enquiries per week</h2>
                    <p>Last 8 weeks, excluding enquiries withdrawn by buyers.</p>
                </div>
                <button type="button" className="link-btn" aria-pressed={asTable} onClick={() => setAsTable(!asTable)}>
                    {asTable ? 'Show as chart' : 'Show as table'}
                </button>
            </header>

            {asTable ? (
                <table className="data-table">
                    <thead><tr><th scope="col">Week starting</th><th scope="col">Enquiries</th><th scope="col">Answered</th></tr></thead>
                    <tbody>{weeks.map((w) => <tr key={w.week_start}><td>{weekLabel(w.week_start)}</td><td>{w.enquiries}</td><td>{w.responded}</td></tr>)}</tbody>
                </table>
            ) : (
                <div className="column-chart" role="group" aria-label="Enquiries per week, column chart">
                    <div className="chart-axis" aria-hidden="true">{ticks.map((t) => <span key={t}>{t}</span>)}</div>
                    <div className="chart-plot">
                        <div className="chart-grid" aria-hidden="true"><i /><i /><i /></div>
                        <div className="chart-bars">
                            {weeks.map((w, i) => (
                                <div className="chart-col" key={w.week_start}>
                                    <button type="button" className="chart-hit"
                                        aria-label={`Week of ${weekLabel(w.week_start)}: ${w.enquiries} enquiries, ${w.responded} answered`}
                                        onMouseEnter={() => setActive(i)} onMouseLeave={() => setActive(null)}
                                        onFocus={() => setActive(i)} onBlur={() => setActive(null)}>
                                        <span className="chart-bar" style={{ height: `${(w.enquiries / top) * 100}%` }} />
                                    </button>
                                    {active === i && (
                                        <div className="chart-tip" role="tooltip">
                                            <strong>Week of {weekLabel(w.week_start)}</strong>
                                            <span>{w.enquiries} enquir{w.enquiries === 1 ? 'y' : 'ies'}</span>
                                            <span>{w.responded} answered</span>
                                        </div>
                                    )}
                                    <span className="chart-x" aria-hidden="true">{weekLabel(w.week_start)}</span>
                                </div>
                            ))}
                        </div>
                    </div>
                </div>
            )}
        </section>
    );
}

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

    const hasEnquiries = data?.weekly_enquiries.some((w) => w.enquiries > 0);
    const hours = data?.median_response_hours;
    const tiles = stats && data ? [
        [stats.offer_views.toLocaleString('en-US'), 'Offer views', 'all time'],
        [stats.total_enquiries, 'Enquiries', 'all time'],
        [stats.response_rate === null ? '—' : `${stats.response_rate}%`, 'Response rate', 'enquiries answered'],
        [hours === null ? '—' : hours < 1 ? '< 1 h' : `${hours} h`, 'Median reply time', 'from enquiry to first reply'],
    ] : null;

    return (
        <DealerLayout title="Analytics" subtitle="How buyers interact with your offers.">
            {error && <div className="alert alert-error" role="alert">Analytics couldn’t be loaded. Please refresh.</div>}
            <div className="stat-tiles">
                {tiles ? tiles.map(([v, l, hint]) => (
                    <div className="stat-tile static" key={l}><span className="stat-num">{v}</span><span className="stat-label">{l}</span><span className="stat-hint">{hint}</span></div>
                )) : Array.from({ length: 4 }, (_, i) => <div key={i} className="skeleton" style={{ height: 92 }} />)}
            </div>

            {data && (hasEnquiries
                ? <WeeklyEnquiriesChart weeks={data.weekly_enquiries} />
                : <div className="empty-state compact"><h3>No enquiries in the last 8 weeks</h3><p>A weekly trend appears here once buyers start enquiring about your offers.</p></div>)}

            {data && (
                <section className="dash-section" style={{ marginTop: '2rem' }}>
                    <div className="dash-section-head"><h2>Most viewed cars</h2></div>
                    {data.top_vehicles.length === 0 ? (
                        <div className="empty-state compact"><h3>No offer activity yet</h3><p>Publish offers to start collecting views.</p></div>
                    ) : (
                        <div className="table-card"><div className="table-scroll">
                            <table className="data-table">
                                <thead><tr><th scope="col">Car</th><th scope="col">Offers</th><th scope="col">Views</th><th scope="col">Enquiries</th><th scope="col">Enquiries per 100 views</th></tr></thead>
                                <tbody>
                                    {data.top_vehicles.map((v) => (
                                        <tr key={v.slug}>
                                            <td>{v.brand} {v.model} {v.variant_name}</td>
                                            <td>{v.offers}</td><td>{v.views}</td><td>{v.enquiries}</td>
                                            <td>{v.views >= 20 ? (v.enquiries / v.views * 100).toFixed(1) : <span className="not-provided" title="Shown after 20 views">Too few views</span>}</td>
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
