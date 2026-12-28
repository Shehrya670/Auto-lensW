import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { FaBalanceScale, FaBell, FaCheckCircle, FaShieldAlt, FaTimes } from 'react-icons/fa';
import api from '../../api';
import { useAuth } from '../../context/AuthContext';
import { formatPKR } from '../../lib/format';

/**
 * 3D-Only Verified Consumer Marketplace (/3d-marketplace)
 * Covers Module G: FR-MKT-01, FR-MKT-02, FR-MKT-03, FR-MKT-06 & UC-11, UC-17.
 * Strictly displays published 3D/360° showrooms with Auction Grade, Seller Type,
 * Verification filters, Save This Search modal, and 3-Car Side-by-Side Comparison Drawer.
 */
function ShowroomMarketplacePage() {
    const { user } = useAuth();
    const [vehicles, setVehicles] = useState([]);
    const [loading, setLoading] = useState(true);
    const [filters, setFilters] = useState({
        q: '',
        city: '',
        make: '',
        min_grade: '',
        seller_type: '',
        verified_only: false,
        max_price: '',
        sort: 'newest',
    });
    const [compareList, setCompareList] = useState([]);
    const [compareOpen, setCompareOpen] = useState(false);
    const [saveMessage, setSaveMessage] = useState('');

    useEffect(() => {
        let alive = true;
        setLoading(true);
        const params = {};
        Object.entries(filters).forEach(([k, v]) => {
            if (v !== '' && v !== false) params[k] = v;
        });
        api.get('/showroom', { params })
            .then((res) => {
                if (alive) setVehicles(res.data?.vehicles || []);
            })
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

    return (
        <div className="capture-page">
            <div className="capture-header">
                <div>
                    <span className="eyebrow"><FaShieldAlt aria-hidden="true" /> Module G • 3D-Only Verified Feed</span>
                    <h1>Verified 3D Vehicle Marketplace</h1>
                    <p className="capture-subtitle">
                        Every listing below includes an interactive 360° digital twin. Filter by verified JDM auction grade, city, budget, and seller type.
                    </p>
                </div>
                <div className="capture-controls-row">
                    <button type="button" className="btn btn-outline btn-sm" onClick={handleSaveSearch}>
                        <FaBell aria-hidden="true" /> Save This Search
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
                    {!user && (
                        <> <Link to="/login?redirect=%2F3d-marketplace" style={{ fontWeight: 700, textDecoration: 'underline' }}>Sign in</Link></>
                    )}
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
                            <option value="">Dealers & Individuals</option>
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
                            <option value="price_asc">Lowest Price</option>
                            <option value="price_desc">Highest Price</option>
                            <option value="mileage_asc">Lowest Mileage</option>
                        </select>
                    </label>
                </div>
                <label className="capture-checkbox" style={{ marginTop: '0.85rem', marginBottom: 0 }}>
                    <input
                        type="checkbox"
                        checked={filters.verified_only}
                        onChange={(e) => setFilters({ ...filters, verified_only: e.target.checked })}
                    />
                    <span><FaCheckCircle aria-hidden="true" /> Show AutoLens Verified listings only</span>
                </label>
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
                            <tr>
                                <th>Spec</th>
                                {compareList.map((c) => <th key={c.id}>{c.title}</th>)}
                            </tr>
                        </thead>
                        <tbody>
                            <tr><td>Price</td>{compareList.map((c) => <td key={c.id}>{formatPKR(c.asking_price)}</td>)}</tr>
                            <tr><td>City</td>{compareList.map((c) => <td key={c.id}>{c.city}</td>)}</tr>
                            <tr><td>Mileage</td>{compareList.map((c) => <td key={c.id}>{c.mileage_km != null ? `${c.mileage_km.toLocaleString('en-US')} km` : '—'}</td>)}</tr>
                            <tr><td>Auction Grade</td>{compareList.map((c) => <td key={c.id}>{c.auction_grade || 'PKDM / N/A'}</td>)}</tr>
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
                    <p>Try widening your budget or save this search to get alerted when a match arrives.</p>
                </div>
            ) : (
                <div className="similar-grid">
                    {vehicles.map((car) => {
                        const inCompare = compareList.some((c) => c.id === car.id);
                        return (
                            <article key={car.id} className="similar-card">
                                <Link to={`/car/${car.slug}?src=marketplace`}>
                                    <div className="similar-thumb">
                                        {car.hero_image && <img src={car.hero_image} alt={car.title} />}
                                        <span className="spinner-pill">360°</span>
                                    </div>
                                </Link>
                                <div className="similar-body">
                                    <div className="showroom-badges" style={{ marginBottom: '0.35rem' }}>
                                        {car.verification_status === 'verified' && <span className="badge badge-pistachio">Verified</span>}
                                        {car.auction_grade && <span className="badge badge-forest">Grade {car.auction_grade}</span>}
                                    </div>
                                    <Link to={`/car/${car.slug}?src=marketplace`}><h4>{car.title}</h4></Link>
                                    <div className="similar-price">{formatPKR(car.asking_price)}</div>
                                    <div className="similar-meta">
                                        {car.city}{car.mileage_km != null ? ` · ${car.mileage_km.toLocaleString('en-US')} km` : ''}
                                    </div>
                                    <button
                                        type="button"
                                        className={`btn btn-sm ${inCompare ? 'btn-primary' : 'btn-outline'}`}
                                        style={{ marginTop: '0.6rem', width: '100%' }}
                                        onClick={() => toggleCompare(car)}
                                        disabled={!inCompare && compareList.length >= 3}
                                    >
                                        {inCompare ? 'Selected for Compare' : 'Compare'}
                                    </button>
                                </div>
                            </article>
                        );
                    })}
                </div>
            )}
        </div>
    );
}

export default ShowroomMarketplacePage;
