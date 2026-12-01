import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../../api';
import { useSavedCars } from '../../context/SavedCarsContext';
import BuyerLayout from './BuyerLayout';
import VariantCard, { VariantCardSkeleton } from '../VariantCard';

function SavedCars() {
    const [cars, setCars] = useState(null);
    const [error, setError] = useState(false);
    const { ids } = useSavedCars();

    useEffect(() => {
        api.get('/saved-cars').then((r) => setCars(r.data.cars || [])).catch(() => { setCars([]); setError(true); });
    }, []);

    // Unsaving from a card's heart button removes it from this list straight away.
    const visible = (cars || []).filter((c) => ids.has(c.id));

    return (
        <BuyerLayout title="Saved cars" subtitle="Your shortlist, with the latest dealer offers for each car.">
            {error && <div className="alert alert-error" role="alert">Your saved cars couldn’t be loaded. Please refresh.</div>}
            {cars === null ? (
                <div className="variant-grid">{[0, 1, 2].map((i) => <VariantCardSkeleton key={i} />)}</div>
            ) : visible.length === 0 ? (
                <div className="empty-state">
                    <h3>No saved cars</h3>
                    <p>Tap the heart on any car in the marketplace to add it to your shortlist.</p>
                    <Link to="/cars" className="btn btn-primary">Browse new cars</Link>
                </div>
            ) : (
                <>
                    <p className="results-count">{visible.length} saved car{visible.length === 1 ? '' : 's'}</p>
                    <div className="variant-grid">{visible.map((c) => <VariantCard key={c.id} car={c} />)}</div>
                </>
            )}
        </BuyerLayout>
    );
}

export default SavedCars;
