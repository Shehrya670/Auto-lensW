import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { FaHeart, FaTrash } from 'react-icons/fa';
import api from '../../api';
import { useSavedCars } from '../../context/SavedCarsContext';
import { formatPKR } from '../../lib/format';

/**
 * Saved 3D Vehicles Shortlist (/buyer/saved-cars) — backed by /api/saved-vehicles.
 */
function SavedVehiclesPage() {
    const { toggle } = useSavedCars();
    const [vehicles, setVehicles] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');

    useEffect(() => {
        let alive = true;
        api.get('/saved-vehicles')
            .then((res) => { if (alive) setVehicles(res.data?.vehicles || []); })
            .catch((err) => { if (alive) setError(err.response?.data?.error || 'Could not load saved cars.'); })
            .finally(() => { if (alive) setLoading(false); });
        return () => { alive = false; };
    }, []);

    const removeVehicle = async (id) => {
        setError('');
        try {
            await toggle(id);
            setVehicles((prev) => prev.filter((v) => v.id !== id));
        } catch (err) {
            setError(err.response?.data?.error || 'Could not remove saved car.');
        }
    };

    return (
        <div className="capture-page">
            <div className="capture-header">
                <div>
                    <span className="eyebrow"><FaHeart aria-hidden="true" /> Shortlist</span>
                    <h1>Saved 3D Vehicles</h1>
                    <p className="capture-subtitle">Compare your favorite verified 360° listings and return to inspect them anytime.</p>
                </div>
                <Link to="/cars" className="btn btn-outline btn-sm">Browse More 3D Cars</Link>
            </div>

            {error && <div className="alert alert-error" role="alert">{error}</div>}

            {loading ? (
                <div className="loading-center"><div className="spinner" role="status" aria-label="Loading saved vehicles" /></div>
            ) : vehicles.length === 0 ? (
                <div className="empty-state compact">
                    <h3>No saved 3D vehicles yet</h3>
                    <p>Tap the heart icon on any vehicle in the marketplace to shortlist it here.</p>
                    <Link to="/cars" className="btn btn-primary btn-sm">Explore 3D Marketplace</Link>
                </div>
            ) : (
                <div className="similar-grid">
                    {vehicles.map((car) => (
                        <article key={car.id} className="similar-card">
                            <Link to={`/car/${car.slug}?src=marketplace`}>
                                <div className="similar-thumb">
                                    {car.hero_image && <img src={car.hero_image} alt={car.title} />}
                                    <span className="spinner-pill">360°</span>
                                </div>
                            </Link>
                            <div className="similar-body">
                                <div className="showroom-badges" style={{ marginBottom: '0.3rem' }}>
                                    {car.verification_status === 'verified' && <span className="badge badge-pistachio">Verified</span>}
                                    {car.auction_grade && <span className="badge badge-forest">Grade {car.auction_grade}</span>}
                                </div>
                                <Link to={`/car/${car.slug}?src=marketplace`}><h4>{car.title}</h4></Link>
                                <div className="similar-price">{formatPKR(car.asking_price)}</div>
                                <div className="similar-meta">{car.city}{car.mileage_km != null ? ` · ${Number(car.mileage_km).toLocaleString('en-US')} km` : ''}</div>
                                <button type="button" className="btn btn-outline btn-sm" style={{ marginTop: '0.6rem', width: '100%' }} onClick={() => removeVehicle(car.id)}>
                                    <FaTrash aria-hidden="true" /> Remove
                                </button>
                            </div>
                        </article>
                    ))}
                </div>
            )}
        </div>
    );
}

export default SavedVehiclesPage;
