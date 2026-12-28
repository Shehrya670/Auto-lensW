import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
    FaBalanceScale, FaBell, FaCalculator, FaCheckCircle, FaCube, FaHeart,
    FaRegHeart, FaShieldAlt, FaTimes,
} from 'react-icons/fa';
import api from '../../api';
import { useAuth } from '../../context/AuthContext';
import { useSavedCars } from '../../context/SavedCarsContext';
import { formatPKR } from '../../lib/format';
import { getRecentCars } from '../../lib/recentCars';

/**
 * Unified Verified 3D Consumer Marketplace (/cars)
 * Displays exclusively published 3D/360° vehicles with v2.0 filters,
 * Price Drop indicators, Save Heart shortlist, Saved Search alerts,
 * and 3-car side-by-side comparison drawer.
 */
function ShowroomMarketplacePage() {
    const { user } = useAuth();
    const { ids: savedIds, toggle: toggleSaved } = useSavedCars();
    const [vehicles, setVehicles] = useState([]);
    const [loading, setLoading] = useState(true);
    const [filters, setFilters] = useState({
        q: '',
        city: '',
        make: '',
        min_grade: '',
        seller_type: '',
        transmission: '',
        fuel_type: '',
        registration_status: '',
        max_engine_cc: '',
        max_owner_count: '',
        max_price: '',
        max_monthly_installment: '',
        min_year: '',
        max_year: '',
        max_mileage: '',
        city_radius_km: '',
        sort: 'newest',
        verified_only: false,
        open_to_exchange: false,
        is_fixed_price: false,
        has_interior: false,
        has_3d: false,
        has_inspection: false,
        has_warranty: false,
    });
    const [compareList, setCompareList] = useState([]);
    const [compareOpen, setCompareOpen] = useState(false);
    const [saveMessage, setSaveMessage] = useState('');
    const recentSlugs = getRecentCars();
    const recentVehicles = recentSlugs
        .map((s) => vehicles.find((v) => v.slug === s))
        .filter(Boolean)
        .slice(0, 4);

    useEffect(() => {
        let alive = true;
        setLoading(true);
        const params = {};
        Object.entries(filters).forEach(([k, v]) => {
            if (v !== '' && v !== false) params[k] = v;
        });
        api.get('/showroom', { params })
            .then((res) => { if (alive) setVehicles(res.data?.vehicles || []); })
            .catch(() => { if (alive) setVehicles([]); })
            .finally(() => { if (alive) setLoading(false); });
        return () => { alive = false; };
    }, [filters]);

    const toggleCompare = (car) => {
        setCompareList((prev) => {
            if (prev.some((c) => c.id === car.id)) return prev.filter((c) => c.id !== car.id);
            if (prev.length >= 3) return prev;
            return [...prev, car];
        });
    };

    const handleSaveSearch = async () => {
        if (!user) {
            setSaveMessage('Sign in to save searches and receive price-drop alerts.');
            return;
        }
        try {
            const name = [filters.city, filters.make, filters.min_grade ? `Grade ${filters.min_grade}+` : '3D Cars'].filter(Boolean).join(' ') || 'Verified 3D Cars';
            await api.post('/saved-searches', { name, filters, frequency: 'instant' });
            setSaveMessage(`Saved "${name}" alert!`);
        } catch (err) {
            setSaveMessage(err.response?.data?.error || 'Could not save search.');
        }
    };

    const handleHeart = async (carId) => {
        try {
            await toggleSaved(carId);
        } catch (err) {
            setSaveMessage(err.response?.data?.error || 'Could not update saved shortlist.');
        }
    };

    return (
        <div className="capture-page">
            <div className="capture-header">
                <div>
                    <span className="eyebrow"><FaShieldAlt aria-hidden="true" /> Used &amp; JDM 3D Verified Marketplace</span>
                    <h1>Verified 3D Vehicle Marketplace</h1>
                    <p className="capture-subtitle">
                        Every car includes an interactive 360° digital twin. Filter by JDM grade, exchange eligibility, inspection, warranty, and true free-orbit 3D.
                    </p>
                </div>
                <div className="capture-controls-row" style={{ flexWrap: 'wrap' }}>
                    <Link to="/valuation" className="btn btn-outline btn-sm"><FaCalculator aria-hidden="true" /> Value My Car</Link>
                    <Link to="/verify-chassis" className="btn btn-outline btn-sm"><FaShieldAlt aria-hidden="true" /> Verify Chassis</Link>
                    <button type="button" className="btn btn-outline btn-sm" onClick={handleSaveSearch}>
                        <FaBell aria-hidden="true" /> Save Search
                    </button>
                    {compareList.length > 0 && (
                        <button type="button" className="btn btn-primary btn-sm" onClick={() => setCompareOpen((v) => !v)}>
                            <FaBalanceScale aria-hidden="true" /> Compare ({compareList.length}/3)
                        </button>
                    )}
                </div>
            </div>

            {saveMessage && (
                <div className="alert alert-info" role="status" style={{ marginBottom: '1rem' }}>
                    {saveMessage}
                </div>
            )}

            <div className="capture-card" style={{ marginBottom: '1.25rem' }}>
                <div className="capture-form-grid">
                    <label className="field">
                        <span>Search</span>
                        <input placeholder="Make, model, variant…" value={filters.q} onChange={(e) => setFilters({ ...filters, q: e.target.value })} />
                    </label>
                    <label className="field">
                        <span>City</span>
                        <select value={filters.city} onChange={(e) => setFilters({ ...filters, city: e.target.value })}>
                            <option value="">All Cities</option>
                            <option value="Islamabad">Islamabad</option>
                            <option value="Lahore">Lahore</option>
                            <option value="Karachi">Karachi</option>
                            <option value="Rawalpindi">Rawalpindi</option>
                        </select>
                    </label>
                    <label className="field">
                        <span>JDM Auction Grade</span>
                        <select value={filters.min_grade} onChange={(e) => setFilters({ ...filters, min_grade: e.target.value })}>
                            <option value="">Any Grade</option>
                            <option value="4">Grade 4.0+</option>
                            <option value="4.5">Grade 4.5+</option>
                        </select>
                    </label>
                    <label className="field">
                        <span>Seller Type</span>
                        <select value={filters.seller_type} onChange={(e) => setFilters({ ...filters, seller_type: e.target.value })}>
                            <option value="">Dealers &amp; Individuals</option>
                            <option value="dealer">Verified Dealerships</option>
                            <option value="individual">Individual Sellers (C2C)</option>
                        </select>
                    </label>
                    <label className="field">
                        <span>Max Price (PKR)</span>
                        <input type="number" placeholder="e.g., 7500000" value={filters.max_price} onChange={(e) => setFilters({ ...filters, max_price: e.target.value })} />
                    </label>
                    <label className="field">
                        <span>Sort By</span>
                        <select value={filters.sort} onChange={(e) => setFilters({ ...filters, sort: e.target.value })}>
                            <option value="newest">Newest 3D Scans</option>
                            <option value="best_deal">Best Value / Deal Rating</option>
                            <option value="biggest_drop">Biggest Price Drop</option>
                            <option value="highest_grade">Highest Auction Grade</option>
                            <option value="recently_inspected">Highest Inspection Score</option>
                            <option value="price_asc">Lowest Price</option>
                            <option value="price_desc">Highest Price</option>
                            <option value="mileage_asc">Lowest Mileage</option>
                        </select>
                    </label>
                    <label className="field">
                        <span>City Radius</span>
                        <select value={filters.city_radius_km} onChange={(e) => setFilters({ ...filters, city_radius_km: e.target.value })}>
                            <option value="">Exact City</option>
                            <option value="50">+50 km Nearby Hubs</option>
                            <option value="100">+100 km Region</option>
                        </select>
                    </label>
                    <label className="field">
                        <span>Transmission</span>
                        <select value={filters.transmission} onChange={(e) => setFilters({ ...filters, transmission: e.target.value })}>
                            <option value="">Any</option>
                            <option value="automatic">Automatic</option>
                            <option value="cvt">CVT</option>
                            <option value="manual">Manual</option>
                            <option value="dct">DCT</option>
                        </select>
                    </label>
                    <label className="field">
                        <span>Fuel Type</span>
                        <select value={filters.fuel_type} onChange={(e) => setFilters({ ...filters, fuel_type: e.target.value })}>
                            <option value="">Any</option>
                            <option value="petrol">Petrol</option>
                            <option value="hybrid">Hybrid</option>
                            <option value="phev">PHEV</option>
                            <option value="electric">Electric</option>
                            <option value="diesel">Diesel</option>
                        </select>
                    </label>
                    <label className="field">
                        <span>Registration</span>
                        <select value={filters.registration_status} onChange={(e) => setFilters({ ...filters, registration_status: e.target.value })}>
                            <option value="">All</option>
                            <option value="registered">Registered</option>
                            <option value="unregistered">Unregistered Import</option>
                        </select>
                    </label>
                    <label className="field">
                        <span>Max Monthly (PKR)</span>
                        <input type="number" placeholder="e.g., 120000" value={filters.max_monthly_installment} onChange={(e) => setFilters({ ...filters, max_monthly_installment: e.target.value })} />
                    </label>
                    <label className="field">
                        <span>Max Mileage (km)</span>
                        <input type="number" placeholder="e.g., 50000" value={filters.max_mileage} onChange={(e) => setFilters({ ...filters, max_mileage: e.target.value })} />
                    </label>
                    <label className="field">
                        <span>Min Year</span>
                        <input type="number" placeholder="e.g., 2019" value={filters.min_year} onChange={(e) => setFilters({ ...filters, min_year: e.target.value })} />
                    </label>
                    <label className="field">
                        <span>Max Owners</span>
                        <select value={filters.max_owner_count} onChange={(e) => setFilters({ ...filters, max_owner_count: e.target.value })}>
                            <option value="">Any</option>
                            <option value="1">1st Owner Only</option>
                            <option value="2">Up to 2 Owners</option>
                        </select>
                    </label>
                </div>

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.85rem', marginTop: '0.85rem' }}>
                    {[
                        ['verified_only', <><FaCheckCircle aria-hidden="true" /> Verified Only</>],
                        ['has_3d', <><FaCube aria-hidden="true" /> Free-Orbit 3D</>],
                        ['has_interior', 'Interior 360°'],
                        ['open_to_exchange', 'Open to Exchange'],
                        ['is_fixed_price', 'No-Haggle Fixed'],
                        ['has_inspection', '200-Pt Inspected'],
                        ['has_warranty', 'Warranty Included'],
                    ].map(([key, label]) => (
                        <label key={key} className="capture-checkbox" style={{ marginBottom: 0 }}>
                            <input
                                type="checkbox"
                                checked={filters[key]}
                                onChange={(e) => setFilters({ ...filters, [key]: e.target.checked })}
                            />
                            <span>{label}</span>
                        </label>
                    ))}
                </div>
            </div>

            {compareOpen && compareList.length > 0 && (
                <section className="capture-card" style={{ marginBottom: '1.25rem' }} aria-label="Side-by-side 3-car comparison">
                    <div className="capture-step-head">
                        <h2><FaBalanceScale aria-hidden="true" /> Side-by-Side 3D Comparison ({compareList.length}/3)</h2>
                        <button type="button" className="btn btn-outline btn-sm" onClick={() => setCompareOpen(false)}>
                            <FaTimes aria-hidden="true" /> Close
                        </button>
                    </div>
                    <table className="data-table">
                        <thead>
                            <tr><th>Spec</th>{compareList.map((c) => <th key={c.id}>{c.title}</th>)}</tr>
                        </thead>
                        <tbody>
                            <tr><td>Price</td>{compareList.map((c) => <td key={c.id}>{formatPKR(c.asking_price)}</td>)}</tr>
                            <tr><td>City</td>{compareList.map((c) => <td key={c.id}>{c.city}</td>)}</tr>
                            <tr><td>Mileage</td>{compareList.map((c) => <td key={c.id}>{c.mileage_km != null ? `${Number(c.mileage_km).toLocaleString('en-US')} km` : '—'}</td>)}</tr>
                            <tr><td>Auction Grade</td>{compareList.map((c) => <td key={c.id}>{c.auction_grade || 'PKDM / N/A'}</td>)}</tr>
                            <tr><td>Inspection</td>{compareList.map((c) => <td key={c.id}>{c.inspection_score ? `${c.inspection_score}/10` : '—'}</td>)}</tr>
                            <tr><td>Verification</td>{compareList.map((c) => <td key={c.id}>{c.verification_status}</td>)}</tr>
                        </tbody>
                    </table>
                </section>
            )}

            {loading ? (
                <div className="loading-center"><div className="spinner" role="status" aria-label="Loading 3D marketplace" /></div>
            ) : vehicles.length === 0 ? (
                <div className="empty-state compact">
                    <h3>No verified 3D listings match these filters</h3>
                    <p>Try widening your filters or save this search to get alerted when a match arrives.</p>
                </div>
            ) : (
                <div className="similar-grid">
                    {vehicles.map((car) => {
                        const inCompare = compareList.some((c) => c.id === car.id);
                        const isSaved = savedIds.has(Number(car.id));
                        return (
                            <article key={car.id} className="similar-card">
                                <Link to={`/car/${car.slug}?src=marketplace`}>
                                    <div className="similar-thumb">
                                        {car.hero_image && <img src={car.hero_image} alt={car.title} />}
                                        <span className="spinner-pill">{car.has_3d ? '3D + 360°' : '360°'}</span>
                                    </div>
                                </Link>
                                <div className="similar-body">
                                    <div className="showroom-badges" style={{ marginBottom: '0.35rem' }}>
                                        {car.verification_status === 'verified' && <span className="badge badge-pistachio">Verified</span>}
                                        {car.deal_label && (
                                            <span className={`badge ${car.deal_tier === 'great_deal' ? 'badge-pistachio' : car.deal_tier === 'above_market' ? 'badge-danger' : 'badge-tint'}`}>
                                                {car.deal_label}
                                            </span>
                                        )}
                                        {car.auction_grade && <span className="badge badge-forest">Grade {car.auction_grade}</span>}
                                        {Number(car.price_drop_pct) > 0 && <span className="badge badge-danger">-{Number(car.price_drop_pct)}% PRICE DROP</span>}
                                        {car.open_to_exchange && <span className="badge badge-tint">Exchange</span>}
                                        {car.is_fixed_price && <span className="badge badge-tint">Fixed</span>}
                                        {car.warranty_badge && <span className="badge badge-pistachio">Warranty</span>}
                                    </div>
                                    <Link to={`/car/${car.slug}?src=marketplace`}><h4>{car.title}</h4></Link>
                                    <div className="similar-price">{formatPKR(car.asking_price)}</div>
                                    <div className="similar-meta">
                                        {car.city}{car.mileage_km != null ? ` · ${Number(car.mileage_km).toLocaleString('en-US')} km` : ''}
                                        {car.inspection_score ? ` · ${car.inspection_score}/10` : ''}
                                    </div>
                                    <div style={{ display: 'flex', gap: '0.45rem', marginTop: '0.6rem' }}>
                                        <button
                                            type="button"
                                            className={`btn btn-sm ${inCompare ? 'btn-primary' : 'btn-outline'}`}
                                            style={{ flex: 1 }}
                                            onClick={() => toggleCompare(car)}
                                            disabled={!inCompare && compareList.length >= 3}
                                        >
                                            {inCompare ? 'Selected' : 'Compare'}
                                        </button>
                                        <button
                                            type="button"
                                            className={`btn btn-sm ${isSaved ? 'btn-primary' : 'btn-outline'}`}
                                            aria-label={isSaved ? `Remove ${car.title} from saved cars` : `Save ${car.title}`}
                                            onClick={() => handleHeart(car.id)}
                                        >
                                            {isSaved ? <FaHeart aria-hidden="true" /> : <FaRegHeart aria-hidden="true" />}
                                        </button>
                                    </div>
                                </div>
                            </article>
                        );
                    })}
                </div>
            )}

            {recentVehicles.length > 0 && (
                <section style={{ marginTop: '2rem' }} aria-label="Recently viewed 3D vehicles">
                    <h2 style={{ marginBottom: '0.75rem' }}>Continue Inspecting (Recently Viewed)</h2>
                    <div className="similar-grid">
                        {recentVehicles.map((car) => (
                            <Link key={`recent-${car.id}`} to={`/car/${car.slug}?src=marketplace`} className="similar-card">
                                <div className="similar-thumb">
                                    {car.hero_image && <img src={car.hero_image} alt={car.title} />}
                                    <span className="spinner-pill">360°</span>
                                </div>
                                <div className="similar-body">
                                    <h4>{car.title}</h4>
                                    <div className="similar-price">{formatPKR(car.asking_price)}</div>
                                    <div className="similar-meta">{car.city}</div>
                                </div>
                            </Link>
                        ))}
                    </div>
                </section>
            )}
        </div>
    );
}

export default ShowroomMarketplacePage;
