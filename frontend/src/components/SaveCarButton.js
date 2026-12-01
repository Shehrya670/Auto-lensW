import React, { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { FaHeart, FaRegHeart } from 'react-icons/fa';
import { useSavedCars } from '../context/SavedCarsContext';
import { useToast } from './Toast';

/** Heart toggle for an exact variant. `variant="icon"` for cards, `"button"` for the detail page. */
function SaveCarButton({ carId, carName, variant = 'icon' }) {
    const { ids, toggle } = useSavedCars();
    const toast = useToast();
    const navigate = useNavigate();
    const location = useLocation();
    const [busy, setBusy] = useState(false);
    const saved = ids.has(carId);

    const onClick = async (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (busy) return;
        setBusy(true);
        try {
            const result = await toggle(carId);
            if (result === 'login') navigate(`/login?redirect=${encodeURIComponent(location.pathname + location.search)}`);
            else if (result === 'not_buyer') toast.info('Saving cars is available for buyer accounts.');
            else if (result === 'saved') toast.success(`${carName} saved`);
            else toast.info(`${carName} removed from saved cars`);
        } catch (err) {
            toast.error(err.response?.data?.error || 'Could not update saved cars. Please try again.');
        } finally {
            setBusy(false);
        }
    };

    const label = saved ? `Remove ${carName} from saved cars` : `Save ${carName}`;
    if (variant === 'button') {
        return (
            <button type="button" className={`btn btn-outline${saved ? ' is-saved' : ''}`} onClick={onClick} aria-pressed={saved} aria-label={label} disabled={busy}>
                {saved ? <FaHeart aria-hidden="true" /> : <FaRegHeart aria-hidden="true" />} {saved ? 'Saved' : 'Save car'}
            </button>
        );
    }
    return (
        <button type="button" className={`save-btn${saved ? ' active' : ''}`} onClick={onClick} aria-pressed={saved} aria-label={label} title={label} disabled={busy}>
            {saved ? <FaHeart aria-hidden="true" /> : <FaRegHeart aria-hidden="true" />}
        </button>
    );
}

export default SaveCarButton;
