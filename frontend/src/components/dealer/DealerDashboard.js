import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { FaArrowRight, FaCamera } from 'react-icons/fa';
import api from '../../api';
import DealerLayout from './DealerLayout';
import { formatPKR } from '../../lib/format';

function DealerDashboard() {
    const [stats, setStats] = useState(null);
    const [offers, setOffers] = useState(null);
    const [notes, setNotes] = useState(null);
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        let alive = true;
        api.get('/dealer/stats').then((r) => alive && setStats(r.data.stats)).catch(() => alive && setFailed(true));
        api.get('/offers/mine').then((r) => alive && setOffers((r.data.offers || []).filter((o) => o.my_role === 'seller' && o.status === 'pending'))).catch(() => alive && setOffers([]));
        api.get('/notifications').then((r) => alive && setNotes(r.data)).catch(() => alive && setNotes({ notifications: [], unread: 0 }));
        return () => { alive = false; };
    }, []);

    const markAllRead = async () => {
        try {
            await api.post('/notifications/read-all');
            setNotes((n) => ({ unread: 0, notifications: n.notifications.map((x) => ({ ...x, read_at: x.read_at || new Date().toISOString() })) }));
        } catch { /* leave as is */ }
    };

    const tiles = stats ? [
        [stats.active_listings, 'Live 3D cars', '/my-listings', stats.draft_listings ? `${stats.draft_listings} draft${stats.draft_listings === 1 ? '' : 's'}` : null],
        [stats.sold_listings, 'Sold units', '/my-listings', null],
        [stats.pending_offers, 'Pending offers', '/dealer/messages?tab=offers', null],
        [stats.pending_bookings, 'Visit requests', '/dealer/messages?tab=bookings', null],
        [(stats.total_views || 0).toLocaleString('en-US'), '3D views', '/dealer/analytics', null],
        [stats.whatsapp_leads || 0, 'WhatsApp leads', '/dealer/analytics', stats.aging_30d ? `${stats.aging_30d} aging >30d` : null],
    ] : [];

    return (
        <DealerLayout
            title="Dealer overview"
            subtitle="Your 3D showroom stock, buyer offers, test drives, and leads at a glance."
            actions={<Link to="/capture" className="btn btn-primary"><FaCamera aria-hidden="true" /> New 3D Scan</Link>}
        >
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

            {stats?.aging_30d > 0 && (
                <div className="notice" role="status">
                    <strong>{stats.aging_30d} live listing{stats.aging_30d === 1 ? '' : 's'} have been on market for 30+ days.</strong>{' '}
                    <Link to="/dealer/analytics">Review aging alerts</Link> to adjust pricing or refresh media.
                </div>
            )}

            <div className="dash-columns">
                <section className="dash-section">
                    <div className="dash-section-head">
                        <h2>Pending buyer offers</h2>
                        <Link to="/dealer/messages?tab=offers" className="see-all-link">Deal desk <FaArrowRight aria-hidden="true" /></Link>
                    </div>
                    {offers === null ? <div className="skeleton" style={{ height: 160 }} />
                        : offers.length === 0 ? (
                            <div className="empty-state compact"><h3>You’re all caught up</h3><p>New structured buyer offers will appear here.</p></div>
                        ) : (
                            <ul className="simple-list">
                                {offers.slice(0, 5).map((o) => (
                                    <li key={o.id}>
                                        <Link to="/dealer/messages?tab=offers">
                                            <strong>{o.vehicle_title}</strong>
                                            <span>{o.buyer_name} · {formatPKR(o.offered_price)}</span>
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
                            <div className="empty-state compact"><h3>No notifications</h3><p>We’ll let you know about offers, bookings, and verification updates.</p></div>
                        ) : (
                            <ul className="simple-list">
                                {notes.notifications.slice(0, 6).map((n) => (
                                    <li key={n.id} className={n.read_at ? '' : 'unread'}>
                                        <div><strong>{n.title}</strong><span>{n.message}</span></div>
                                        <time dateTime={n.created_at}>{String(n.created_at || '').slice(0, 10)}</time>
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
