import React, { useState } from 'react';
import { FaCalendarCheck } from 'react-icons/fa';
import api from '../../api';
import Modal from '../ui/Modal';
import AntiScamBanner from './AntiScamBanner';

function BookTestDriveModal({ open, onClose, vehicle }) {
    const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    const [bookingType, setBookingType] = useState('test_drive');
    const [meetingMode, setMeetingMode] = useState('showroom_visit');
    const [preferredDate, setPreferredDate] = useState(tomorrow);
    const [preferredSlot, setPreferredSlot] = useState('11:00 AM – 12:00 PM');
    const [locationNote, setLocationNote] = useState('');
    const [busy, setBusy] = useState(false);
    const [doneMsg, setDoneMsg] = useState('');
    const [error, setError] = useState('');

    if (!open || !vehicle) return null;

    const handleSubmit = async (e) => {
        e.preventDefault();
        setError('');
        setBusy(true);
        try {
            await api.post('/bookings', {
                vehicle_id: vehicle.id,
                booking_type: bookingType,
                meeting_mode: meetingMode,
                preferred_date: preferredDate,
                preferred_slot: preferredSlot,
                location_note: locationNote.trim() || undefined,
            });
            setDoneMsg('Booking requested! The seller/dealer will confirm your slot in My Deals & Messages.');
        } catch (err) {
            setError(err.response?.data?.error || 'Could not request booking.');
        } finally {
            setBusy(false);
        }
    };

    return (
        <Modal open={open} onClose={onClose} title="Book Test Drive or Inspection">
            <div className="share-kit-body">
                <AntiScamBanner compact />
                {error && <div className="alert alert-error" role="alert">{error}</div>}
                {doneMsg ? (
                    <div className="alert alert-success" role="status">{doneMsg}</div>
                ) : (
                    <form onSubmit={handleSubmit} className="tax-estimator-body">
                        <label className="field">
                            <span>Request Type</span>
                            <select value={bookingType} onChange={(e) => setBookingType(e.target.value)}>
                                <option value="test_drive">Test Drive</option>
                                <option value="physical_inspection">200-Point Physical Inspection</option>
                            </select>
                        </label>
                        <label className="field">
                            <span>Meeting Mode</span>
                            <select value={meetingMode} onChange={(e) => setMeetingMode(e.target.value)}>
                                <option value="showroom_visit">Safe Showroom / Public Hub</option>
                                <option value="seller_location">Seller Location</option>
                                <option value="doorstep">Home / Doorstep (if offered)</option>
                            </select>
                        </label>
                        <label className="field">
                            <span>Preferred Date *</span>
                            <input type="date" value={preferredDate} min={new Date().toISOString().slice(0, 10)} onChange={(e) => setPreferredDate(e.target.value)} required />
                        </label>
                        <label className="field">
                            <span>Time Slot *</span>
                            <select value={preferredSlot} onChange={(e) => setPreferredSlot(e.target.value)}>
                                <option>10:00 AM – 11:00 AM</option>
                                <option>11:00 AM – 12:00 PM</option>
                                <option>2:00 PM – 3:00 PM</option>
                                <option>4:00 PM – 5:00 PM</option>
                                <option>6:00 PM – 7:00 PM</option>
                            </select>
                        </label>
                        <label className="field">
                            <span>Area / Landmark Note (Optional)</span>
                            <input placeholder={`e.g., F-10 Markaz, ${vehicle.city}`} value={locationNote} onChange={(e) => setLocationNote(e.target.value)} />
                        </label>
                        <button type="submit" className="btn btn-primary btn-full" disabled={busy}>
                            <FaCalendarCheck aria-hidden="true" /> {busy ? 'Requesting…' : 'Send Booking Request'}
                        </button>
                    </form>
                )}
            </div>
        </Modal>
    );
}

export default BookTestDriveModal;
