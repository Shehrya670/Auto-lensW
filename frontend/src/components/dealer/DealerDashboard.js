import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { FaArrowRight } from 'react-icons/fa';
import api from '../../api';
import DealerLayout from './DealerLayout';
import { formatDate } from '../buyer/enquiryStatus';

function DealerDashboard() {
    const [stats, setStats] = useState(null);
    const [leads, setLeads] = useState(null);
    const [notes, setNotes] = useState(null);
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        let alive = true;
        api.get('/dealer/stats').then((r) => alive && setStats(r.data.stats)).catch(() => alive && setFailed(true));
        api.get('/dealer/leads', { params: { status: 'new' } }).then((r) => alive && setLeads(r.data.leads)).catch(() => alive && setLeads([]));
        api.get('/notifications').then((r) => alive && setNotes(r.data)).catch(() => alive && setNotes({ notifications: [], unread: 0 }));
        return () => { alive = false; };
    }, []);

    const markAllRead = async () => {
        try {
            await api.post('/notifications/read-all');
            setNotes((n) => ({ unread: 0, notifications: n.notifications.map((x) => ({ ...x, read_at: x.read_at || new Date().toISOString() })) }));
        } catch { /* leave as is */ }
    };

    const pct = (v) => (v === null || v === undefined ? '—' : `${v}%`);
    const tiles = stats ? [
        [stats.active_offers, 'Live offers', '/dealer/offers', stats.draft_offers ? `${stats.draft_offers} draft${stats.draft_offers === 1 ? '' : 's'}` : null],
        [stats.units_in_stock, 'Cars in stock', '/dealer/inventory', `${stats.inventory_lines} inventory line${stats.inventory_lines === 1 ? '' : 's'}`],
        [stats.pending_enquiries, 'New enquiries', '/dealer/leads', `${stats.total_enquiries} total`],
        [pct(stats.response_rate), 'Response rate', '/dealer/leads', null],
        [stats.offer_views.toLocaleString('en-US'), 'Offer views', '/dealer/analytics', null],
        [pct(stats.lead_conversion), 'Lead conversion', '/dealer/analytics', 'enquiries marked as sold'],
    ] : [];

    return (
        <DealerLayout title="Dealer overview" subtitle="Your offers, stock and buyer enquiries at a glance."
            actions={<Link to="/dealer/offers?new=1" className="btn btn-primary">New offer</Link>}>
            {failed && <div className="alert alert-error" role="alert">Your dashboard couldn’t be loaded. Refresh the page to try again.</div>}

            <div className="stat-tiles six">
                {stats ? tiles.map(([value, label, to, hint]) => (
                    <Link key={label} to={to} className="stat-tile">
                        <span className="stat-num">{value}</span>
                        <span className="stat-label">{label}</span>
                        {hint && <span className="stat-hint">{hint}</span>}
                    </Link>
                )) : Array.from({ length: 6 }, (_, i) => <div key={i} className="skeleton" style={{ height: 92 }} />)}
            </div>

            {stats?.expiring_soon > 0 && (
                <div className="notice" role="status">
                    <strong>{stats.expiring_soon} offer{stats.expiring_soon === 1 ? '' : 's'} expire within 3 days.</strong>{' '}
                    <Link to="/dealer/offers">Review offers</Link> so buyers keep seeing your prices.
                </div>
            )}

            <div className="dash-columns">
                <section className="dash-section">
                    <div className="dash-section-head">
                        <h2>New enquiries</h2>
                        <Link to="/dealer/leads" className="see-all-link">All leads <FaArrowRight aria-hidden="true" /></Link>
                    </div>
                    {leads === null ? <div className="skeleton" style={{ height: 160 }} />
                        : leads.length === 0 ? (
                            <div className="empty-state compact"><h3>You’re all caught up</h3><p>New buyer enquiries will appear here.</p></div>
                        ) : (
                            <ul className="simple-list">
                                {leads.slice(0, 5).map((l) => (
                                    <li key={l.id}>
                                        <Link to={`/dealer/leads?focus=${l.id}`}>
                                            <strong>{l.car.brand} {l.car.model} {l.car.variant_name}</strong>
                                            <span>{l.buyer.name} · {formatDate(l.created_at)}</span>
                                        </Link>
                                    </li>
                                ))}
                            </ul>
                        )}
                </section>

                <section className="dash-section">
                    <div className="dash-section-head">
                        <h2>Notifications {notes?.unread ? <span className="tab-count">{notes.unread}</span> : null}</h2>
                        {notes?.unread > 0 && <button type="button" className="link-btn" onClick={markAllRead}>Mark all read</button>}
                    </div>
                    {notes === null ? <div className="skeleton" style={{ height: 160 }} />
                        : notes.notifications.length === 0 ? (
                            <div className="empty-state compact"><h3>No notifications</h3><p>We’ll let you know about enquiries and verification updates.</p></div>
                        ) : (
                            <ul className="simple-list">
                                {notes.notifications.slice(0, 6).map((n) => (
                                    <li key={n.id} className={n.read_at ? '' : 'unread'}>
                                        <div><strong>{n.title}</strong><span>{n.message}</span></div>
                                        <time dateTime={n.created_at}>{formatDate(n.created_at)}</time>
                                    </li>
                                ))}
                            </ul>
                        )}
                </section>
            </div>
        </DealerLayout>
    );
}

export default DealerDashboard;
