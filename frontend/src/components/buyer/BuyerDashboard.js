import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { FaArrowRight } from 'react-icons/fa';
import api from '../../api';
import { useAuth } from '../../context/AuthContext';
import BuyerLayout from './BuyerLayout';
import EnquiryCard from './EnquiryCard';
import VariantCard, { VariantCardSkeleton } from '../VariantCard';
import { getRecentCars, clearRecentCars } from '../../lib/recentCars';
import { OPEN_STATUSES } from './enquiryStatus';
import { formatLakh } from '../../lib/format';

function Section({ title, link, linkText, children }) {
    return (
        <section className="dash-section">
            <div className="dash-section-head">
                <h2>{title}</h2>
                {link && <Link to={link} className="see-all-link">{linkText} <FaArrowRight aria-hidden="true" /></Link>}
            </div>
            {children}
        </section>
    );
}

function BuyerDashboard() {
    const { user } = useAuth();
    const [saved, setSaved] = useState(null);
    const [enquiries, setEnquiries] = useState(null);
    const [recent, setRecent] = useState(null);
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        let alive = true;
        api.get('/saved-cars').then((r) => alive && setSaved(r.data.cars || [])).catch(() => alive && (setSaved([]), setFailed(true)));
        api.get('/enquiries/mine').then((r) => alive && setEnquiries(r.data.enquiries || [])).catch(() => alive && (setEnquiries([]), setFailed(true)));
        const slugs = getRecentCars();
        if (slugs.length) {
            api.get('/catalog/summaries', { params: { slugs: slugs.join(',') } })
                .then((r) => alive && setRecent(r.data.cars || []))
                .catch(() => alive && setRecent([]));
        } else {
            setRecent([]);
        }
        return () => { alive = false; };
    }, []);

    const active = (enquiries || []).filter((e) => OPEN_STATUSES.includes(e.status));
    const replies = (enquiries || []).filter((e) => e.dealer_response && OPEN_STATUSES.includes(e.status));
    const quotes = (enquiries || []).filter((e) => e.quotation && !e.quotation.is_expired);
    const loading = saved === null || enquiries === null;

    const tiles = [
        [saved?.length, 'Saved cars', '/buyer/saved-cars'],
        [active.length, 'Active enquiries', '/buyer/enquiries?status=open'],
        [replies.length, 'Dealer replies', '/buyer/enquiries?status=open'],
        [quotes.length, 'Valid quotations', '/buyer/enquiries?status=quoted'],
    ];

    return (
        <BuyerLayout
            title={`Welcome back, ${user?.name?.split(' ')[0] || 'there'}`}
            subtitle={user?.budget_max ? `Your budget: up to PKR ${formatLakh(user.budget_max)}${user.city ? ` · ${user.city}` : ''}` : 'Track the cars you are comparing and every dealer conversation.'}
            actions={<Link to="/cars" className="btn btn-primary">Find a car</Link>}
        >
            {failed && <div className="alert alert-error" role="alert">Some of your data couldn’t be loaded. Refresh the page to try again.</div>}

            <div className="stat-tiles">
                {tiles.map(([value, label, to]) => (
                    <Link key={label} to={to} className="stat-tile">
                        <span className="stat-num">{loading ? '–' : value}</span>
                        <span className="stat-label">{label}</span>
                    </Link>
                ))}
            </div>

            <Section title="Active enquiries" link="/buyer/enquiries" linkText="All enquiries">
                {enquiries === null ? <div className="skeleton" style={{ height: 120 }} />
                    : active.length === 0 ? (
                        <div className="empty-state compact">
                            <h3>No active enquiries</h3>
                            <p>Open a car, compare its dealer offers and request a quotation.</p>
                            <Link to="/cars" className="btn btn-outline btn-sm">Browse cars</Link>
                        </div>
                    ) : (
                        <div className="enquiry-list">{active.slice(0, 3).map((e) => <EnquiryCard key={e.id} enquiry={e} compact />)}</div>
                    )}
            </Section>

            <Section title="Saved cars" link={saved?.length ? '/buyer/saved-cars' : null} linkText="All saved cars">
                {saved === null ? (
                    <div className="variant-grid">{[0, 1, 2].map((i) => <VariantCardSkeleton key={i} />)}</div>
                ) : saved.length === 0 ? (
                    <div className="empty-state compact">
                        <h3>No saved cars yet</h3>
                        <p>Tap the heart on any car to keep it here with its latest offers.</p>
                    </div>
                ) : (
                    <div className="variant-grid">{saved.slice(0, 3).map((c) => <VariantCard key={c.id} car={c} />)}</div>
                )}
            </Section>

            {recent && recent.length > 0 && (
                <Section title="Recently compared">
                    <div className="variant-grid">{recent.slice(0, 3).map((c) => <VariantCard key={c.id} car={c} />)}</div>
                    <button type="button" className="link-btn" style={{ marginTop: '0.75rem' }} onClick={() => { clearRecentCars(); setRecent([]); }}>
                        Clear history on this device
                    </button>
                </Section>
            )}
        </BuyerLayout>
    );
}

export default BuyerDashboard;
