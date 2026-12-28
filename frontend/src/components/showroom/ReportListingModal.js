import React, { useState } from 'react';
import { FaFlag } from 'react-icons/fa';
import api from '../../api';
import Modal from '../ui/Modal';

const REASONS = [
    ['odometer_fraud', 'Odometer Rollback / Meter Tampering'],
    ['fake_auction_sheet', 'Forged or Altered JDM Auction Sheet'],
    ['misleading_price', 'Fake / Bait Price'],
    ['sold_not_updated', 'Car Already Sold'],
    ['duplicate_listing', 'Duplicate Listing'],
    ['other', 'Other Issue'],
];

/**
 * Report Suspicious Listing Modal (FR-MKT-07) — wired to POST /api/vehicles/:id/report.
 */
function ReportListingModal({ open, onClose, vehicle }) {
    const [reason, setReason] = useState('odometer_fraud');
    const [details, setDetails] = useState('');
    const [busy, setBusy] = useState(false);
    const [done, setDone] = useState('');
    const [error, setError] = useState('');

    if (!open || !vehicle) return null;

    const handleSubmit = async (e) => {
        e.preventDefault();
        setBusy(true);
        setError('');
        setDone('');
        try {
            await api.post(`/vehicles/${vehicle.id}/report`, {
                reason,
                details: details.trim() || undefined,
            });
            setDone('Report submitted to AutoLens Admin Moderation. Thank you for protecting buyers.');
            setDetails('');
        } catch (err) {
            setError(err.response?.data?.error || 'Could not submit report.');
        } finally {
            setBusy(false);
        }
    };

    return (
        <Modal open={open} onClose={onClose} title={`Report Listing — ${vehicle.title}`}>
            <div className="share-kit-body">
                {error && <div className="alert alert-error" role="alert">{error}</div>}
                {done ? (
                    <div className="alert alert-success" role="status">{done}</div>
                ) : (
                    <form onSubmit={handleSubmit} className="tax-estimator-body">
                        <label className="field">
                            <span>Reason *</span>
                            <select value={reason} onChange={(e) => setReason(e.target.value)}>
                                {REASONS.map(([val, label]) => <option key={val} value={val}>{label}</option>)}
                            </select>
                        </label>
                        <label className="field">
                            <span>Details (Optional)</span>
                            <textarea
                                rows={3}
                                maxLength={1000}
                                placeholder="Describe what looks suspicious (e.g., auction mileage mismatch)…"
                                value={details}
                                onChange={(e) => setDetails(e.target.value)}
                            />
                        </label>
                        <button type="submit" className="btn btn-primary btn-full" disabled={busy}>
                            <FaFlag aria-hidden="true" /> {busy ? 'Submitting…' : 'Submit Fraud Report'}
                        </button>
                    </form>
                )}
            </div>
        </Modal>
    );
}

export default ReportListingModal;
