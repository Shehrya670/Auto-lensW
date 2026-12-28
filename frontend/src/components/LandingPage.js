import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
    FaArrowRight, FaCheck, FaBalanceScale, FaShieldAlt, FaReceipt, FaMapMarkerAlt,
    FaSearch, FaListOl, FaFileInvoice, FaInfoCircle,
} from 'react-icons/fa';
import api from '../api';
import HeroSearch from './HeroSearch';
import VariantCard, { VariantCardSkeleton } from './VariantCard';
import { formatPKR, FACTOR_LABELS } from '../lib/format';

const DEFAULT_WEIGHTS = { cost: 35, availability: 25, delivery: 20, reliability: 10, flexibility: 10 };

const FACTOR_HELP = {
    cost: 'Complete purchase cost: price, discount, charges, insurance and registration. Each 1% above the cheapest offer costs 10 points.',
    availability: 'Confirmed stock scores highest, then incoming stock, then cars on order.',
    delivery: 'Shorter confirmed delivery times score higher. 60+ days earns nothing.',
    reliability: 'Verification, reviews and response rate — only scored once there is enough evidence.',
    flexibility: 'Smaller booking amounts and refundable bookings score higher.',
};

const EXAMPLE_SCORE = [['cost', 92], ['availability', 100], ['delivery', 95], ['flexibility', 70]];

// Illustrative figures only — rendered with an explicit "Illustrative example" label.
const EXAMPLE_OFFERS = [
    { name: 'Dealer A', base: 6_650_000, discount: 0, charges: 45_000, insurance: 140_000, registration: 210_000 },
    { name: 'Dealer B', base: 6_700_000, discount: 50_000, charges: 20_000, insurance: 120_000, registration: 150_000, best: true },
    { name: 'Dealer C', base: 6_620_000, discount: null, charges: 25_000, insurance: 130_000, registration: null },
];
const exampleTotal = (o) => (o.discount === null || o.registration === null ? null
    : o.base - o.discount + o.charges + o.insurance + o.registration);

function HeroSection() {
    return (
        <section className="hero-section">
            <div className="container hero-grid">
                <div>
                    <span className="hero-badge"><FaMapMarkerAlt aria-hidden="true" /> Islamabad &amp; Rawalpindi · New cars only</span>
                    <h1 className="hero-title">Find your best <span className="highlight-mark">new‑car deal.</span></h1>
                    <p className="hero-subtitle">
                        Compare verified dealer offers, actual availability, delivery times and complete purchase
                        costs — all in one place.
                    </p>
                    <HeroSearch />
                    <div className="hero-cta-row">
                        <Link to="/cars" className="btn btn-primary btn-lg">Compare cars <FaArrowRight aria-hidden="true" /></Link>
                        <a href="#how-it-works" className="btn btn-outline btn-lg">How it works</a>
                    </div>
                </div>

                <div className="hero-visual">
                    <div className="hero-photo">
                        <img src="/images/hero-cars.jpg" alt="New cars lined up in a dealership showroom" />
                    </div>
                    <aside className="hero-score-card" aria-label="Example Deal Score">
                        <header>
                            <h4>Deal Score</h4>
                            <span className="score-pill">91<small>/100</small></span>
                        </header>
                        <div className="mini-bars">
                            {EXAMPLE_SCORE.map(([key, value]) => (
                                <div className="factor-row" key={key}>
                                    <span className="label">{FACTOR_LABELS[key]}</span>
                                    <span className="bar"><i style={{ width: `${value}%` }} /></span>
                                    <span className="value">{value}</span>
                                </div>
                            ))}
                        </div>
                        <p>Illustrative example. Every score shows exactly why an offer ranks where it does.</p>
                    </aside>
                </div>
            </div>
        </section>
    );
}

function StatsStrip() {
    const [stats, setStats] = useState(null);
    useEffect(() => {
        api.get('/catalog/stats').then((r) => setStats(r.data.stats)).catch(() => setStats(null));
    }, []);
    if (!stats || !stats.variants) return null;

    const allDemo = stats.verified_dealers > 0 && stats.demo_dealers === stats.verified_dealers;
    const items = [
        [stats.variants, 'exact car variants'],
        [stats.live_offers, 'live dealer offers'],
        [stats.verified_dealers, allDemo ? 'demo dealerships' : 'verified dealerships'],
        [stats.cities, stats.cities === 1 ? 'city covered' : 'cities covered'],
    ];
    return (
        <section className="stats-strip" aria-label="Marketplace at a glance">
            <div className="container">
                <div className="stats-inner">
                    {items.map(([value, label]) => (
                        <div className="stat-item" key={label}>
                            <span className="stat-num">{value.toLocaleString('en-US')}</span>
                            <span className="stat-label">{label}</span>
                        </div>
                    ))}
                </div>
                {allDemo && (
                    <p className="stats-note">
                        <FaInfoCircle aria-hidden="true" /> All dealerships and offers currently shown are DEMO data for this MVP — not real businesses.
                    </p>
                )}
            </div>
        </section>
    );
}

function PopularCars() {
    const [cars, setCars] = useState([]);
    const [status, setStatus] = useState('loading');
    useEffect(() => {
        api.get('/catalog/cars', { params: { sort: 'most_offers', limit: 6 } })
            .then((r) => { setCars(r.data.cars || []); setStatus('ready'); })
            .catch(() => setStatus('error'));
    }, []);

    return (
        <section className="section" id="popular">
            <div className="container">
                <div className="section-head-row">
                    <div className="section-head">
                        <span className="eyebrow">Popular new cars</span>
                        <h2 className="section-title">Most-compared cars right now</h2>
                        <p className="section-subtitle">Ranked by the number of live dealer offers you can compare.</p>
                    </div>
                    <Link to="/cars" className="see-all-link">Browse all cars <FaArrowRight aria-hidden="true" /></Link>
                </div>

                {status === 'loading' && (
                    <div className="variant-grid">{Array.from({ length: 6 }, (_, i) => <VariantCardSkeleton key={i} />)}</div>
                )}
                {status === 'error' && (
                    <div className="empty-state">
                        <h3>Cars couldn't be loaded</h3>
                        <p>The marketplace service didn't respond. Please try again in a moment.</p>
                        <button type="button" className="btn btn-outline" onClick={() => window.location.reload()}>Retry</button>
                    </div>
                )}
                {status === 'ready' && cars.length === 0 && (
                    <div className="empty-state">
                        <h3>No cars listed yet</h3>
                        <p>Dealer offers will appear here as soon as they are published.</p>
                    </div>
                )}
                {status === 'ready' && cars.length > 0 && (
                    <div className="variant-grid">{cars.map((car) => <VariantCard key={car.id} car={car} />)}</div>
                )}
            </div>
        </section>
    );
}

function HowItWorks() {
    const steps = [
        [FaSearch, 'Pick the exact variant', 'Search by brand, model, variant, city and budget. No vague listings — one exact car.'],
        [FaListOl, 'See every dealer offer', 'All live offers for that variant, side by side, from verified dealers.'],
        [FaBalanceScale, 'Compare the full cost', 'Price, discount, charges, insurance, registration, stock, delivery and booking terms.'],
        [FaFileInvoice, 'Request a quotation', 'Send a quotation request to the dealer you choose and track the response.'],
    ];
    return (
        <section className="section section-tinted" id="how-it-works">
            <div className="container">
                <div className="section-head center">
                    <span className="eyebrow">How AutoLens works</span>
                    <h2 className="section-title">One car. Multiple dealers. One best deal.</h2>
                </div>
                <div className="steps-grid">
                    {steps.map(([Icon, title, text], i) => (
                        <div className="step-card" key={title}>
                            <div className="step-no">{i + 1}</div>
                            <h3><Icon aria-hidden="true" style={{ marginRight: '0.4rem', fontSize: '0.85rem' }} />{title}</h3>
                            <p>{text}</p>
                        </div>
                    ))}
                </div>
            </div>
        </section>
    );
}

function WhyCompleteCost() {
    const rows = [
        ['Advertised price', (o) => o.base],
        ['Discount', (o) => (o.discount === null ? null : o.discount === 0 ? 0 : -o.discount)],
        ['Additional charges', (o) => o.charges],
        ['Insurance', (o) => o.insurance],
        ['Registration', (o) => o.registration],
    ];
    const cell = (v) => (v === null ? <span className="not-provided">Not provided</span> : formatPKR(v));

    return (
        <section className="section" id="compare">
            <div className="container compare-split">
                <div>
                    <span className="eyebrow">Why complete deal comparison matters</span>
                    <h2 className="section-title">The lowest advertised price is rarely the cheapest car.</h2>
                    <p className="section-subtitle">
                        Charges, insurance and registration differ from dealer to dealer. AutoLens adds them up so you
                        compare what you will actually pay.
                    </p>
                    <ul className="check-list">
                        <li><FaCheck aria-hidden="true" /><span><strong>Full cost breakdown</strong> for every offer, line by line.</span></li>
                        <li><FaCheck aria-hidden="true" /><span><strong>Unknown costs stay unknown.</strong> We show “Not provided” — never a silent zero.</span></li>
                        <li><FaCheck aria-hidden="true" /><span><strong>Stock and delivery</strong> sit right next to the price.</span></li>
                    </ul>
                </div>

                <div className="table-card">
                    <div className="table-card-head">
                        <h4>Same variant, three dealers</h4>
                        <span className="badge badge-demo">Illustrative example</span>
                    </div>
                    <div className="table-scroll">
                        <table className="data-table">
                            <thead>
                                <tr>
                                    <th scope="col">Cost item</th>
                                    {EXAMPLE_OFFERS.map((o) => (
                                        <th scope="col" key={o.name} className={o.best ? 'col-best' : undefined}>{o.name}</th>
                                    ))}
                                </tr>
                            </thead>
                            <tbody>
                                {rows.map(([label, get]) => (
                                    <tr key={label}>
                                        <td>{label}</td>
                                        {EXAMPLE_OFFERS.map((o) => <td key={o.name} className={o.best ? 'col-best' : undefined}>{cell(get(o))}</td>)}
                                    </tr>
                                ))}
                                <tr className="total-row">
                                    <td>Total purchase cost</td>
                                    {EXAMPLE_OFFERS.map((o) => {
                                        const t = exampleTotal(o);
                                        return <td key={o.name} className={o.best ? 'col-best' : undefined}>{t === null ? 'Incomplete' : formatPKR(t)}</td>;
                                    })}
                                </tr>
                            </tbody>
                        </table>
                    </div>
                    <p className="table-note">
                        Dealer A advertises the lowest price, yet Dealer B is PKR 105,000 cheaper in total. Dealer C hides two costs, so its total can't be confirmed.
                    </p>
                </div>
            </div>
        </section>
    );
}

function DealScoreSection() {
    const [weights, setWeights] = useState(DEFAULT_WEIGHTS);
    const [version, setVersion] = useState(null);
    useEffect(() => {
        api.get('/v1/deal-score/config')
            .then((r) => { setWeights(r.data.weights); setVersion(r.data.scoring_version); })
            .catch(() => {});
    }, []);
    const total = Object.values(weights).reduce((s, w) => s + Number(w), 0) || 1;

    return (
        <section className="section section-tinted" id="deal-score">
            <div className="container score-explainer">
                <div>
                    <span className="eyebrow">The Deal Score</span>
                    <h2 className="section-title">A transparent 0–100 score for every offer.</h2>
                    <p className="section-subtitle">
                        Offers for the same exact variant are scored against each other on five factors. You always see
                        the breakdown and a plain-language reason for the ranking.
                    </p>
                    <ul className="rule-list">
                        <li>
                            <h4><FaShieldAlt aria-hidden="true" /> Advertising can't buy a better score</h4>
                            <p>Sponsored offers are clearly labelled and never influence the Deal Score.</p>
                        </li>
                        <li>
                            <h4><FaReceipt aria-hidden="true" /> Hidden costs can't make an offer look cheaper</h4>
                            <p>An undisclosed cost is estimated at the highest value other dealers disclosed, and the score is marked as an estimate.</p>
                        </li>
                        <li>
                            <h4><FaBalanceScale aria-hidden="true" /> No reliability score without evidence</h4>
                            <p>New dealers aren't rated until they have enough reviews or enquiry history.</p>
                        </li>
                    </ul>
                </div>

                <div className="weights-card" aria-label="Deal Score weights">
                    {Object.keys(FACTOR_LABELS).map((key) => {
                        const pct = Math.round((Number(weights[key]) / total) * 100);
                        return (
                            <div className="weight-item" key={key}>
                                <header><h4>{FACTOR_LABELS[key]}</h4><span className="pct">{pct}%</span></header>
                                <div className="bar accent"><i style={{ width: `${pct}%` }} /></div>
                                <p>{FACTOR_HELP[key]}</p>
                            </div>
                        );
                    })}
                    <div className="weights-foot">
                        Current weights{version ? ` · scoring engine ${version}` : ''}. Weights are set by AutoLens administrators and published here.
                    </div>
                </div>
            </div>
        </section>
    );
}

function Benefits() {
    const items = [
        [FaShieldAlt, 'Verified dealer network', 'Dealers are approved by AutoLens before they can publish offers. Demo dealers are always labelled.'],
        [FaReceipt, 'No surprises at delivery', 'See every disclosed cost before you visit a showroom, and which costs a dealer left out.'],
        [FaBalanceScale, 'Decide in minutes, not weeks', 'Stop calling showrooms one by one. Every offer for your car is on one page.'],
    ];
    return (
        <section className="section">
            <div className="container">
                <div className="section-head">
                    <span className="eyebrow">Built on trust</span>
                    <h2 className="section-title">Why buyers use AutoLens</h2>
                </div>
                <div className="benefit-grid">
                    {items.map(([Icon, title, text]) => (
                        <div className="benefit-card" key={title}>
                            <div className="benefit-icon"><Icon aria-hidden="true" /></div>
                            <h3>{title}</h3>
                            <p>{text}</p>
                        </div>
                    ))}
                </div>
            </div>
        </section>
    );
}

function DealerCta() {
    return (
        <section className="section" id="dealers" style={{ paddingTop: 0 }}>
            <div className="container">
                <div className="dealer-cta">
                    <div>
                        <span className="eyebrow">For dealerships</span>
                        <h2>Reach buyers who already know which car they want.</h2>
                        <p>Publish transparent offers, keep stock and delivery times up to date, and receive qualified quotation requests.</p>
                        <div className="actions">
                            <Link to="/signup?role=dealer" className="btn btn-primary">Become a partner dealer <FaArrowRight aria-hidden="true" /></Link>
                            <Link to="/login" className="btn btn-outline">Dealer sign in</Link>
                        </div>
                    </div>
                    <ul className="dealer-points">
                        <li><FaCheck aria-hidden="true" /> Manage stock, offers and buyer leads from one dealer portal</li>
                        <li><FaCheck aria-hidden="true" /> Ranked on deal quality — not on advertising spend</li>
                        <li><FaCheck aria-hidden="true" /> Leads arrive with the exact variant and offer attached</li>
                    </ul>
                </div>
            </div>
        </section>
    );
}

function LiveShowroomsSection() {
    const [vehicles, setVehicles] = useState([]);
    useEffect(() => {
        api.get('/showroom', { params: { limit: 3 } })
            .then((r) => setVehicles(r.data.vehicles || []))
            .catch(() => setVehicles([]));
    }, []);
    if (!vehicles.length) return null;
    return (
        <section className="section" id="showrooms-3d" style={{ paddingTop: 0 }}>
            <div className="container">
                <div className="section-head-row">
                    <div className="section-head">
                        <span className="eyebrow">AutoLens 360° Showrooms</span>
                        <h2>Inspect real cars in interactive 360°</h2>
                    </div>
                    <Link to="/3d-marketplace" className="see-all-link">Browse all 3D showrooms <FaArrowRight aria-hidden="true" /></Link>
                </div>
                <div className="similar-grid">
                    {vehicles.map((item) => (
                        <Link key={item.id} to={`/car/${item.slug}?src=marketplace`} className="similar-card">
                            <div className="similar-thumb">
                                {item.hero_image && <img src={item.hero_image} alt={item.title} />}
                                <span className="spinner-pill">360° · {item.frame_count} angles</span>
                            </div>
                            <div className="similar-body">
                                <h4>{item.title}</h4>
                                <div className="similar-price">{formatPKR(item.asking_price)}</div>
                                <div className="similar-meta">
                                    {item.city}
                                    {item.auction_grade ? ` · JDM Grade ${item.auction_grade}` : ''}
                                    {item.verification_status === 'verified' ? ' · Verified' : ''}
                                </div>
                            </div>
                        </Link>
                    ))}
                </div>
            </div>
        </section>
    );
}

function LandingPage() {
    return (
        <div className="landing">
            <HeroSection />
            <StatsStrip />
            <LiveShowroomsSection />
            <PopularCars />
            <HowItWorks />
            <WhyCompleteCost />
            <DealScoreSection />
            <Benefits />
            <DealerCta />
        </div>
    );
}

export default LandingPage;
