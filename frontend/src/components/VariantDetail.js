import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { FaChevronRight, FaInfoCircle, FaCheck } from 'react-icons/fa';
import api from '../api';
import { useAuth } from '../context/AuthContext';
import { useToast } from './Toast';
import CarSilhouette from './CarSilhouette';
import OfferCard from './offers/OfferCard';
import ComparePanel from './offers/ComparePanel';
import QuoteDialog from './offers/QuoteDialog';
import SaveCarButton from './SaveCarButton';
import { recordRecentCar } from '../lib/recentCars';
import { formatPKR, formatLakh, transmissionLabel, fuelLabel } from '../lib/format';

const MAX_COMPARE = 3;
const OFFER_SORTS = {
    rank: (a, b) => a.score.rank - b.score.rank,
    total: (a, b) => a.cost.estimated_total - b.cost.estimated_total || a.score.rank - b.score.rank,
    delivery: (a, b) => (a.delivery_estimate_days ?? 999) - (b.delivery_estimate_days ?? 999) || a.score.rank - b.score.rank,
};
const BUYER_ROLES = ['buyer', 'seller'];

function VariantDetail() {
    const { slug } = useParams();
    const [params, setParams] = useSearchParams();
    const city = params.get('city') || '';
    const navigate = useNavigate();
    const location = useLocation();
    const { user } = useAuth();
    const toast = useToast();

    const [data, setData] = useState(null);
    const [status, setStatus] = useState('loading');
    const [offerSort, setOfferSort] = useState('rank');
    const [compareIds, setCompareIds] = useState([]);
    const [showCompare, setShowCompare] = useState(false);
    const [dialog, setDialog] = useState(null); // { offer, type }
    const compareRef = useRef(null);

    useEffect(() => {
        let alive = true;
        setStatus('loading');
        api.get(`/catalog/cars/${encodeURIComponent(slug)}`, { params: city ? { city } : {} })
            .then((r) => { if (alive) { setData(r.data); setStatus('ready'); } })
            .catch((err) => { if (alive) setStatus(err.response?.status === 404 ? 'not_found' : 'error'); });
        return () => { alive = false; };
    }, [slug, city]);

    // Deep links like /cars/x#offers: ScrollManager runs before the data arrives, so retry once loaded.
    useEffect(() => {
        if (status !== 'ready' || !location.hash) return undefined;
        const id = requestAnimationFrame(() => document.getElementById(location.hash.slice(1))?.scrollIntoView({ block: 'start' }));
        return () => cancelAnimationFrame(id);
    }, [status, location.hash]);

    // Selections refer to the current peer group only.
    useEffect(() => { setCompareIds([]); setShowCompare(false); }, [slug, city]);

    useEffect(() => { if (data) recordRecentCar(data.car.slug); }, [data]);

    useEffect(() => {
        if (data) document.title = `${data.car.brand.name} ${data.car.model.name} ${data.car.variant_name} — dealer offers | AutoLens`;
        return () => { document.title = 'AutoLens — Verified 3D Cars & Best Dealer Deals in Pakistan'; };
    }, [data]);

    const offers = useMemo(() => (data ? [...data.offers].sort(OFFER_SORTS[offerSort]) : []), [data, offerSort]);
    const compared = useMemo(() => offers.filter((o) => compareIds.includes(o.id)), [offers, compareIds]);

    const toggleCompare = (id) => setCompareIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id)
        : ids.length >= MAX_COMPARE ? ids : [...ids, id]));

    const openCompare = () => {
        setShowCompare(true);
        requestAnimationFrame(() => compareRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    };

    const requestOffer = (offer, type) => {
        if (!user) {
            navigate(`/login?redirect=${encodeURIComponent(location.pathname + location.search)}`);
            return;
        }
        if (!BUYER_ROLES.includes(user.user_type)) {
            toast.info('Only buyer accounts can send quotation requests.');
            return;
        }
        setDialog({ offer, type });
    };
    const closeDialog = useCallback(() => setDialog(null), []);

    const setCity = (value) => setParams(value ? { city: value } : {});

    if (status === 'loading') {
        return <div className="loading-center" style={{ minHeight: '60vh' }}><div className="spinner" role="status" aria-label="Loading" /></div>;
    }
    if (status === 'not_found' || status === 'error') {
        return (
            <div className="detail-page">
                <div className="empty-state">
                    <h3>{status === 'not_found' ? 'We couldn’t find that car' : 'This car could not be loaded'}</h3>
                    <p>{status === 'not_found' ? 'It may have been renamed or removed from the catalogue.' : 'Please check your connection and try again.'}</p>
                    <Link to="/cars" className="btn btn-primary">Browse all new cars</Link>
                </div>
            </div>
        );
    }

    const { car, cities, siblings, scoring } = data;
    const title = `${car.brand.name} ${car.model.name} ${car.variant_name}`;
    const specs = car.specifications || {};
    const best = data.offers.find((o) => o.score.rank === 1);

    return (
        <div className="detail-page">
            <nav className="breadcrumb" aria-label="Breadcrumb">
                <Link to="/cars">New cars</Link><FaChevronRight aria-hidden="true" />
                <Link to={`/cars?brand=${car.brand.slug}`}>{car.brand.name}</Link><FaChevronRight aria-hidden="true" />
                <Link to={`/cars?brand=${car.brand.slug}&model=${car.model.slug}`}>{car.model.name}</Link><FaChevronRight aria-hidden="true" />
                <span aria-current="page">{car.variant_name}</span>
            </nav>

            <section className="detail-hero">
                <div className="detail-media">
                    {car.image_url ? <img src={car.image_url} alt={title} /> : <CarSilhouette bodyType={car.model.body_type} />}
                    {!car.image_url && <span className="media-caption">Photo not available</span>}
                </div>

                <div className="detail-summary">
                    <div className="variant-kicker">{car.brand.name} · {car.model.name} · {car.model_year}</div>
                    <h1 className="detail-title">{car.variant_name}</h1>
                    <div className="spec-chips">
                        {car.engine && <span className="chip">{car.engine}</span>}
                        <span className="chip">{transmissionLabel(car.transmission)}</span>
                        <span className="chip">{fuelLabel(car.fuel_type)}</span>
                        <span className="chip">{car.model.body_type}</span>
                        {car.seating_capacity && <span className="chip">{car.seating_capacity} seats</span>}
                    </div>

                    <div className="price-panel">
                        <div className="price-row">
                            <span className="k">Official ex-factory price</span>
                            <span className="v strong">{formatPKR(car.price.ex_factory, 'Not published')}</span>
                        </div>
                        {car.price.ex_factory && <div className="price-row"><span className="k" /><span className="v"><small>≈ {formatLakh(car.price.ex_factory)}</small></span></div>}
                        <div className="price-row">
                            <span className="k">Effective date</span>
                            <span className="v">{car.price.effective_date ? new Date(car.price.effective_date).toLocaleDateString('en-GB') : 'Not stated'}</span>
                        </div>
                        {car.price.source && <p className="price-source"><FaInfoCircle aria-hidden="true" /> Source: {car.price.source}</p>}
                    </div>

                    <div className="summary-stats">
                        <div><span className="stat-num">{car.offers.count}</span><span className="stat-label">live offer{car.offers.count === 1 ? '' : 's'}{city ? ` in ${city}` : ''}</span></div>
                        <div><span className="stat-num">{car.offers.lowest_total !== null ? formatLakh(car.offers.lowest_total) : '—'}</span><span className="stat-label">lowest complete total</span></div>
                        <div><span className="stat-num">{car.offers.best_score !== null ? Math.round(car.offers.best_score) : '—'}</span><span className="stat-label">best Deal Score</span></div>
                    </div>

                    <div className="hero-actions">
                        {best && <a href="#offers" className="btn btn-primary">Compare {car.offers.count} offer{car.offers.count === 1 ? '' : 's'}</a>}
                        {best && <button type="button" className="btn btn-outline" onClick={() => requestOffer(best, 'quotation')}>Request quote from #1</button>}
                        <SaveCarButton carId={car.id} carName={`${car.model.name} ${car.variant_name}`} variant="button" />
                    </div>
                </div>
            </section>

            <section className="offers-section" id="offers" aria-labelledby="offers-title">
                <div className="offers-head">
                    <div>
                        <h2 id="offers-title" className="section-title">Dealer offers</h2>
                        <p className="section-subtitle">
                            Ranked by Deal Score ({scoring.peer_group.toLowerCase()}). Total = base price − discount + charges + insurance + registration + other disclosed costs.
                            Costs a dealer did not provide are shown as “Not provided” and are never counted as zero.
                        </p>
                    </div>
                    <div className="offers-controls">
                        <label className="field-compact">
                            <span>City</span>
                            <select className="select" value={city} onChange={(e) => setCity(e.target.value)}>
                                <option value="">All cities</option>
                                {cities.map((c) => <option key={c} value={c}>{c}</option>)}
                            </select>
                        </label>
                        <label className="field-compact">
                            <span>Sort offers</span>
                            <select className="select" value={offerSort} onChange={(e) => setOfferSort(e.target.value)}>
                                <option value="rank">Deal Score</option>
                                <option value="total">Lowest total cost</option>
                                <option value="delivery">Fastest delivery</option>
                            </select>
                        </label>
                    </div>
                </div>

                {offers.length === 0 ? (
                    <div className="empty-state">
                        <h3>No live dealer offers{city ? ` in ${city}` : ''} right now</h3>
                        <p>{city ? 'Try all cities, or look at another variant of this model.' : 'Dealers haven’t published an offer for this exact variant yet. Check another variant below.'}</p>
                        {city && <button type="button" className="btn btn-primary" onClick={() => setCity('')}>Show all cities</button>}
                    </div>
                ) : (
                    <div className="offer-list">
                        {offers.map((o) => (
                            <OfferCard key={o.id} offer={o} selected={compareIds.includes(o.id)}
                                compareDisabled={compareIds.length >= MAX_COMPARE}
                                onToggleCompare={toggleCompare} onRequest={requestOffer} />
                        ))}
                    </div>
                )}

                {showCompare && compared.length > 0 && (
                    <ComparePanel ref={compareRef} offers={compared} onRequest={requestOffer}
                        onRemove={toggleCompare} onClose={() => setShowCompare(false)} />
                )}

                <p className="scoring-meta">
                    Scoring engine {scoring.engine_version} · weights {scoring.weights_version} · calculated {new Date(scoring.calculated_at).toLocaleString('en-GB')}.
                    {' '}Sponsored placement never affects the Deal Score. <Link to="/#deal-score">How the Deal Score works</Link>
                </p>
            </section>

            {(specs.features?.length > 0 || specs.safety?.length > 0) && (
                <section className="specs-section" aria-label="Specifications">
                    <h2 className="section-title">Specifications</h2>
                    <div className="specs-columns">
                        <dl className="terms-list">
                            <dt>Engine</dt><dd>{car.engine || 'Not stated'}{car.engine_cc ? ` (${car.engine_cc} cc)` : ''}</dd>
                            <dt>Transmission</dt><dd>{transmissionLabel(car.transmission)}</dd>
                            <dt>Fuel</dt><dd>{fuelLabel(car.fuel_type)}</dd>
                            <dt>Body type</dt><dd style={{ textTransform: 'capitalize' }}>{car.model.body_type}</dd>
                            <dt>Seating</dt><dd>{car.seating_capacity || 'Not stated'}</dd>
                            <dt>Dimensions</dt><dd>{specs.dimensions || 'Not provided'}</dd>
                        </dl>
                        {specs.features?.length > 0 && (
                            <div><h4>Features</h4><ul className="feature-list">{specs.features.map((f) => <li key={f}><FaCheck aria-hidden="true" /> {f}</li>)}</ul></div>
                        )}
                        {specs.safety?.length > 0 && (
                            <div><h4>Safety</h4><ul className="feature-list">{specs.safety.map((f) => <li key={f}><FaCheck aria-hidden="true" /> {f}</li>)}</ul></div>
                        )}
                    </div>
                </section>
            )}

            {siblings.length > 0 && (
                <section className="specs-section" aria-label="Other variants">
                    <h2 className="section-title">Other {car.model.name} variants</h2>
                    <div className="sibling-list">
                        {siblings.map((s) => (
                            <Link key={s.slug} to={`/cars/${s.slug}`} className="sibling-card">
                                <span>{s.variant_name} · {s.model_year}</span>
                                <span className="num">{formatPKR(s.ex_factory_price, 'Price not published')}</span>
                            </Link>
                        ))}
                    </div>
                </section>
            )}

            {compareIds.length > 0 && !showCompare && (
                <div className="compare-tray" role="region" aria-label="Comparison tray">
                    <span><strong>{compareIds.length}</strong> of {MAX_COMPARE} offers selected</span>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setCompareIds([])}>Clear</button>
                    <button type="button" className="btn btn-accent btn-sm" onClick={openCompare} disabled={compareIds.length < 2}>
                        {compareIds.length < 2 ? 'Select one more' : 'Compare side by side'}
                    </button>
                </div>
            )}

            {dialog && <QuoteDialog offer={dialog.offer} type={dialog.type} carTitle={title} onClose={closeDialog} />}
        </div>
    );
}

export default VariantDetail;
