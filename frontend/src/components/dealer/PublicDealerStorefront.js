import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { FaClock, FaMapMarkerAlt, FaPhoneAlt, FaShieldAlt, FaStar, FaStore, FaWhatsapp } from 'react-icons/fa';
import api from '../../api';
import { formatPKR } from '../../lib/format';

/**
 * Public Dealership Virtual Showroom Microsite (/dealer/:slug)
 * Covers Module F: FR-B2B-05, FR-B2B-07 & UC-16.
 * Renders verified dealership branding (falling back cleanly to AutoLens theme on Starter/expired tiers),
 * hours, map pin, direct WhatsApp inquiry button, and filterable live 3D vehicle stock.
 */
function PublicDealerStorefront() {
    const { slug } = useParams();
    const [data, setData] = useState(null);
    const [status, setStatus] = useState('loading');
    const [makeFilter, setMakeFilter] = useState('');
    const [bodyFilter, setBodyFilter] = useState('');
    const [reviewsData, setReviewsData] = useState({ avg_rating: null, count: 0, reviews: [] });
    const [reviewRating, setReviewRating] = useState(5);
    const [reviewText, setReviewText] = useState('');
    const [reviewMsg, setReviewMsg] = useState('');

    useEffect(() => {
        api.get(`/dealers/${slug}/reviews`)
            .then((res) => setReviewsData({ avg_rating: res.data?.avg_rating ?? null, count: res.data?.count || 0, reviews: res.data?.reviews || [] }))
            .catch(() => {});
    }, [slug]);

    const submitReview = async (e) => {
        e.preventDefault();
        setReviewMsg('');
        try {
            await api.post(`/dealers/${slug}/reviews`, { rating: Number(reviewRating), review: reviewText.trim() || undefined });
            const res = await api.get(`/dealers/${slug}/reviews`);
            setReviewsData({ avg_rating: res.data?.avg_rating ?? null, count: res.data?.count || 0, reviews: res.data?.reviews || [] });
            setReviewText('');
            setReviewMsg('Review saved. Thank you!');
        } catch (err) {
            setReviewMsg(err.response?.data?.error || 'Could not submit review.');
        }
    };

    useEffect(() => {
        let alive = true;
        setStatus('loading');
        const params = {};
        if (makeFilter) params.make = makeFilter;
        if (bodyFilter) params.body_type = bodyFilter;

        api.get(`/dealers/${slug}`, { params })
            .then((res) => {
                if (!alive) return;
                setData(res.data);
                setStatus('ready');
            })
            .catch(() => {
                if (!alive) return;
                setStatus('error');
            });
        return () => { alive = false; };
    }, [slug, makeFilter, bodyFilter]);

    if (status === 'loading') {
        return (
            <div className="capture-page">
                <div className="loading-center" style={{ minHeight: '45vh' }}>
                    <div className="spinner" role="status" aria-label="Loading dealership showroom" />
                </div>
            </div>
        );
    }

    if (status === 'error' || !data?.dealer) {
        return (
            <div className="capture-page">
                <div className="empty-state" role="alert">
                    <h2>Dealership Showroom Unavailable</h2>
                    <p>This virtual showroom does not exist or has not completed AutoLens verification.</p>
                    <Link to="/cars" className="btn btn-primary">Explore Verified 3D Marketplace</Link>
                </div>
            </div>
        );
    }

    const { dealer, inventory } = data;
    const isWhiteLabel = Boolean(dealer.branding?.white_label_active);

    return (
        <div className={`storefront-page theme-${dealer.branding?.studio_theme || 'autolens_forest'}`}>
            <div className="container">
                <header className="storefront-hero">
                    {isWhiteLabel && dealer.branding.banner_url && (
                        <img src={dealer.branding.banner_url} alt={`${dealer.business_name} banner`} className="storefront-banner" />
                    )}
                    <div className="storefront-hero-inner">
                        <div className="storefront-identity">
                            {isWhiteLabel && dealer.branding.logo_url ? (
                                <img src={dealer.branding.logo_url} alt={`${dealer.business_name} logo`} className="storefront-logo" />
                            ) : (
                                <div className="storefront-logo-fallback" aria-hidden="true"><FaStore /></div>
                            )}
                            <div>
                                <div className="showroom-badges">
                                    <span className="badge badge-pistachio"><FaShieldAlt aria-hidden="true" /> Verified Dealership</span>
                                    {dealer.is_demo && <span className="badge badge-tint">DEMO Showroom</span>}
                                    {isWhiteLabel && <span className="badge badge-forest">Pro White-Label</span>}
                                </div>
                                <h1>{dealer.business_name}</h1>
                                <p className="showroom-meta-line">
                                    <span><FaMapMarkerAlt aria-hidden="true" /> {dealer.address}, {dealer.city}</span>
                                    {dealer.business_hours && <span><FaClock aria-hidden="true" /> {dealer.business_hours}</span>}
                                </p>
                            </div>
                        </div>

                        <div className="storefront-actions">
                            {dealer.whatsapp_url && (
                                <a href={dealer.whatsapp_url} target="_blank" rel="noopener noreferrer" className="btn btn-primary">
                                    <FaWhatsapp aria-hidden="true" /> WhatsApp Showroom
                                </a>
                            )}
                            {dealer.phone && (
                                <a href={`tel:${dealer.phone.replace(/[^\d+]/g, '')}`} className="btn btn-outline">
                                    <FaPhoneAlt aria-hidden="true" /> {dealer.phone}
                                </a>
                            )}
                            {dealer.map_url && (
                                <a href={dealer.map_url} target="_blank" rel="noopener noreferrer" className="btn btn-outline">
                                    <FaMapMarkerAlt aria-hidden="true" /> View on Maps
                                </a>
                            )}
                        </div>
                    </div>
                    {dealer.description && <p className="storefront-desc">{dealer.description}</p>}
                </header>

                <section className="storefront-inventory" aria-label="Live 3D Inventory">
                    <div className="storefront-filter-bar">
                        <h2>Live 3D Inventory ({inventory.length})</h2>
                        <div className="storefront-filters">
                            <input
                                type="text"
                                placeholder="Filter by make (e.g., Toyota)"
                                value={makeFilter}
                                onChange={(e) => setMakeFilter(e.target.value)}
                                aria-label="Filter inventory by make"
                            />
                            <select value={bodyFilter} onChange={(e) => setBodyFilter(e.target.value)} aria-label="Filter by body type">
                                <option value="">All Body Types</option>
                                <option value="sedan">Sedan</option>
                                <option value="hatchback">Hatchback</option>
                                <option value="suv">SUV</option>
                                <option value="crossover">Crossover</option>
                                <option value="kei">Kei</option>
                            </select>
                        </div>
                    </div>

                    {inventory.length === 0 ? (
                        <div className="empty-state compact">
                            <h3>No matching 3D vehicles in stock</h3>
                            <p>Try clearing filters or message the showroom directly on WhatsApp.</p>
                        </div>
                    ) : (
                        <div className="similar-grid">
                            {inventory.map((car) => (
                                <Link key={car.id} to={`/car/${car.slug}?src=storefront`} className="similar-card">
                                    <div className="similar-thumb">
                                        {car.hero_image && <img src={car.hero_image} alt={car.title} />}
                                        <span className="spinner-pill">360°</span>
                                    </div>
                                    <div className="similar-body">
                                        <h4>{car.title}</h4>
                                        <div className="similar-price">{formatPKR(car.asking_price)}</div>
                                        <div className="similar-meta">
                                            {car.mileage_km != null ? `${car.mileage_km.toLocaleString('en-US')} km` : car.city}
                                            {car.auction_grade ? ` · Grade ${car.auction_grade}` : ''}
                                        </div>
                                    </div>
                                </Link>
                            ))}
                        </div>
                    )}
                </section>

                <section className="capture-card" style={{ marginTop: '1.5rem' }} aria-label="Verified Dealership Reviews">
                    <div className="capture-step-head">
                        <h2><FaStar aria-hidden="true" /> Buyer Reviews {reviewsData.avg_rating ? `(${reviewsData.avg_rating}/5 · ${reviewsData.count})` : ''}</h2>
                    </div>
                    {reviewMsg && <div className="alert alert-info" role="status" style={{ marginBottom: '0.75rem' }}>{reviewMsg}</div>}
                    <form onSubmit={submitReview} className="capture-form-grid" style={{ marginBottom: '1rem' }}>
                        <label className="field">
                            <span>Rating</span>
                            <select value={reviewRating} onChange={(e) => setReviewRating(Number(e.target.value))}>
                                {[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n} Star{n === 1 ? '' : 's'}</option>)}
                            </select>
                        </label>
                        <label className="field" style={{ gridColumn: 'span 2' }}>
                            <span>Your Review</span>
                            <input placeholder="Share your experience visiting or transacting with this showroom…" value={reviewText} onChange={(e) => setReviewText(e.target.value)} />
                        </label>
                        <div style={{ display: 'flex', alignItems: 'flex-end' }}>
                            <button type="submit" className="btn btn-primary btn-full">Post Review</button>
                        </div>
                    </form>
                    {reviewsData.reviews.length === 0 ? (
                        <p className="capture-hint">No buyer reviews yet.</p>
                    ) : (
                        <div style={{ display: 'grid', gap: '0.6rem' }}>
                            {reviewsData.reviews.map((r) => (
                                <div key={r.id} className="cert-section-box">
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                        <strong>{r.buyer_name} · {'★'.repeat(r.rating)}{'☆'.repeat(5 - r.rating)}</strong>
                                        {r.purchase_verified && <span className="badge badge-pistachio">Verified Interaction</span>}
                                    </div>
                                    {r.review && <p style={{ margin: '0.3rem 0 0' }}>{r.review}</p>}
                                </div>
                            ))}
                        </div>
                    )}
                </section>
            </div>
        </div>
    );
}

export default PublicDealerStorefront;
