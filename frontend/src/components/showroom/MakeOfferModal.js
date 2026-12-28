import React, { useEffect, useState } from 'react';
import { FaHandshake } from 'react-icons/fa';
import api from '../../api';
import Modal from '../ui/Modal';
import AntiScamBanner from './AntiScamBanner';
import { formatPKR } from '../../lib/format';

function MakeOfferModal({ open, onClose, vehicle }) {
    const [offeredPrice, setOfferedPrice] = useState(vehicle?.asking_price ? String(Math.round(vehicle.asking_price * 0.96)) : '');
    const [myVehicles, setMyVehicles] = useState([]);
    const [exchangeVehicleId, setExchangeVehicleId] = useState('');
    const [exchangeNote, setExchangeNote] = useState('');
    const [message, setMessage] = useState('');
    const [busy, setBusy] = useState(false);
    const [status, setStatus] = useState('');
    const [error, setError] = useState('');

    useEffect(() => {
        if (!open || !vehicle?.open_to_exchange) return undefined;
        let alive = true;
        api.get('/vehicles/mine')
            .then((r) => {
                if (alive) setMyVehicles((r.data?.vehicles || []).filter((v) => v.id !== vehicle.id));
            })
            .catch(() => {});
        return () => { alive = false; };
    }, [open, vehicle?.open_to_exchange, vehicle?.id]);

    if (!open || !vehicle) return null;

    const handleSubmit = async (e) => {
        e.preventDefault();
        setError('');
        setStatus('');
        setBusy(true);
        try {
            await api.post('/offers', {
                vehicle_id: vehicle.id,
                offered_price: Number(offeredPrice),
                exchange_vehicle_id: exchangeVehicleId ? Number(exchangeVehicleId) : null,
                exchange_note: exchangeNote.trim() || undefined,
                message: message.trim() || undefined,
            });
            setStatus('Offer submitted! Track seller replies and your closing checklist in My Deals & Messages.');
        } catch (err) {
            setError(err.response?.data?.error || 'Could not submit offer.');
        } finally {
            setBusy(false);
        }
    };

    return (
        <Modal open={open} onClose={onClose} title={`Make an Offer — ${vehicle.title}`}>
            <div className="share-kit-body">
                <AntiScamBanner compact />
                <p className="capture-hint">Asking price: <strong>{formatPKR(vehicle.asking_price)}</strong></p>

                {error && <div className="alert alert-error" role="alert">{error}</div>}
                {status ? (
                    <div className="alert alert-success" role="status">{status}</div>
                ) : (
                    <form onSubmit={handleSubmit} className="tax-estimator-body">
                        <label className="field">
                            <span>Your Offer (PKR) *</span>
                            <input
                                type="number"
                                min="50000"
                                step="10000"
                                value={offeredPrice}
                                onChange={(e) => setOfferedPrice(e.target.value)}
                                required
                            />
                        </label>
                        {vehicle.open_to_exchange && (
                            <>
                                {myVehicles.length > 0 && (
                                    <label className="field">
                                        <span>Link Your AutoLens 3D Car for Trade-In (Optional)</span>
                                        <select value={exchangeVehicleId} onChange={(e) => setExchangeVehicleId(e.target.value)}>
                                            <option value="">No linked car (use note below)</option>
                                            {myVehicles.map((mv) => (
                                                <option key={mv.id} value={mv.id}>{mv.title} ({formatPKR(mv.asking_price)})</option>
                                            ))}
                                        </select>
                                    </label>
                                )}
                                <label className="field">
                                    <span>Exchange / Trade-In Note (Optional)</span>
                                    <input
                                        placeholder="e.g., 2019 Suzuki Alto VXL + cash difference"
                                        value={exchangeNote}
                                        onChange={(e) => setExchangeNote(e.target.value)}
                                    />
                                </label>
                            </>
                        )}
                        <label className="field">
                            <span>Message to Seller</span>
                            <textarea
                                rows={3}
                                placeholder="Ready to inspect this weekend after verifying original documents."
                                value={message}
                                onChange={(e) => setMessage(e.target.value)}
                            />
                        </label>
                        <button type="submit" className="btn btn-primary btn-full" disabled={busy}>
                            <FaHandshake aria-hidden="true" /> {busy ? 'Sending Offer…' : 'Submit Structured Offer'}
                        </button>
                    </form>
                )}
            </div>
        </Modal>
    );
}

export default MakeOfferModal;
