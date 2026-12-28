import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { FaCamera, FaCar, FaCheckCircle, FaEdit, FaEye, FaPause, FaTrash } from 'react-icons/fa';
import { useAuth } from '../context/AuthContext';
import { useToast } from './Toast';
import api from '../api';
import { formatPKR } from '../lib/format';

/**
 * Seller & Dealer 3D Vehicle Listings Manager (/my-listings)
 * Backed by /api/vehicles/mine (vehicles_3d). Supports inline price/mileage edits
 * (automatically logged to listing_audit_events & vehicle_price_history when live)
 * and lifecycle status transitions (published / paused / reserved / sold).
 */
function MyListings() {
    const { user } = useAuth();
    const navigate = useNavigate();
    const toast = useToast();
    const [vehicles, setVehicles] = useState([]);
    const [loading, setLoading] = useState(true);
    const [editingId, setEditingId] = useState(null);
    const [editForm, setEditForm] = useState({ asking_price: '', mileage_km: '' });
    const [socialPack, setSocialPack] = useState(null);

    const openSocialPack = async (id) => {
        try {
            const res = await api.get(`/vehicles/${id}/syndication-pack`);
            setSocialPack(res.data?.pack || null);
        } catch (err) {
            toast.error(err.response?.data?.error || 'Could not generate syndication pack');
        }
    };

    useEffect(() => {
        if (!user) { setLoading(false); return; }
        api.get('/vehicles/mine')
            .then((r) => setVehicles(r.data.vehicles || []))
            .catch(() => toast.error('Failed to load your 3D listings'))
            .finally(() => setLoading(false));
    }, [user]); // eslint-disable-line react-hooks/exhaustive-deps

    if (!user) {
        return (
            <div className="auth-container">
                <div className="auth-card" style={{ textAlign: 'center' }}>
                    <h2>My 3D Listings</h2>
                    <p className="auth-subtitle">Log in to manage your 360° vehicle listings.</p>
                    <button type="button" className="btn btn-primary btn-full" onClick={() => navigate('/login')}>Login</button>
                </div>
            </div>
        );
    }

    const changeStatus = async (id, nextStatus) => {
        try {
            const res = await api.post(`/vehicles/${id}/status`, { status: nextStatus });
            setVehicles((prev) => prev.map((v) => (v.id === id ? { ...v, status: res.data.vehicle.status } : v)));
            toast.success(`Listing marked ${nextStatus}`);
        } catch (err) {
            toast.error(err.response?.data?.error || 'Could not update listing status');
        }
    };

    const reserveHold48h = async (id) => {
        try {
            const res = await api.post(`/vehicles/${id}/reserve`, { hold_hours: 48 });
            setVehicles((prev) => prev.map((v) => (v.id === id ? { ...v, status: 'reserved', reserved_until: res.data.vehicle.reserved_until } : v)));
            toast.success('Reserved with 48h digital hold timer');
        } catch (err) {
            toast.error(err.response?.data?.error || 'Could not reserve listing');
        }
    };

    const deleteDraft = async (id) => {
        if (!window.confirm('Delete this draft 3D vehicle?')) return;
        try {
            await api.delete(`/vehicles/${id}`);
            setVehicles((prev) => prev.filter((v) => v.id !== id));
            toast.success('Draft deleted');
        } catch (err) {
            toast.error(err.response?.data?.error || 'Only draft vehicles can be deleted');
        }
    };

    const startEdit = (v) => {
        setEditingId(v.id);
        setEditForm({ asking_price: String(v.asking_price || ''), mileage_km: v.mileage_km != null ? String(v.mileage_km) : '' });
    };

    const saveEdit = async (id) => {
        try {
            const payload = { asking_price: Number(editForm.asking_price) };
            if (editForm.mileage_km !== '') payload.mileage_km = Number(editForm.mileage_km);
            const res = await api.put(`/vehicles/${id}`, payload);
            setVehicles((prev) => prev.map((v) => (v.id === id ? { ...v, asking_price: res.data.vehicle.asking_price, mileage_km: res.data.vehicle.mileage_km } : v)));
            setEditingId(null);
            toast.success('Updated listing (price/mileage edits are audit-logged)');
        } catch (err) {
            toast.error(err.response?.data?.error || 'Could not update listing');
        }
    };

    return (
        <div className="capture-page">
            <div className="capture-header">
                <div>
                    <span className="eyebrow">3D Garage</span>
                    <h1>My 3D Listings</h1>
                    <p className="capture-subtitle">Manage your 360° scans, adjust asking prices, and mark vehicles reserved or sold.</p>
                </div>
                <Link to="/capture" className="btn btn-primary">
                    <FaCamera aria-hidden="true" /> New 3D Scan
                </Link>
            </div>

            {loading ? (
                <div className="loading-center"><div className="spinner" role="status" aria-label="Loading listings" /></div>
            ) : vehicles.length === 0 ? (
                <div className="empty-state">
                    <div className="empty-icon"><FaCar /></div>
                    <h3>No 3D listings yet</h3>
                    <p>Use the Guided Capture Studio to scan your first vehicle in 360°.</p>
                    <Link to="/capture" className="btn btn-primary">Start 3D Capture</Link>
                </div>
            ) : (
                <div style={{ display: 'grid', gap: '0.85rem' }}>
                    {vehicles.map((v) => (
                        <article key={v.id} className="listing-card">
                            <div className="listing-thumb">
                                {v.hero_image ? <img src={v.hero_image} alt={v.title} /> : (
                                    <div className="no-image-placeholder" style={{ height: '100%' }}>
                                        <FaCar style={{ fontSize: '1.5rem', opacity: 0.2 }} />
                                    </div>
                                )}
                            </div>
                            <div className="listing-info">
                                <div className="listing-title">{v.title}</div>
                                <div className="listing-price">{formatPKR(v.asking_price)}</div>
                                <div className="listing-meta">
                                    {v.city} · {v.frame_count || 0} angles · {v.view_count || 0} views · {v.whatsapp_click_count || 0} WA clicks
                                </div>
                                <div className="showroom-badges" style={{ marginTop: '0.35rem' }}>
                                    <span className={`badge ${v.status === 'published' ? 'badge-pistachio' : v.status === 'sold' ? 'badge-danger' : 'badge-tint'}`}>
                                        {v.status.toUpperCase()}
                                    </span>
                                    <span className="badge badge-tint">{v.verification_status}</span>
                                    {v.status === 'reserved' && v.reserved_until && (
                                        <span className="badge badge-tint">Hold until {String(v.reserved_until).slice(0, 10)}</span>
                                    )}
                                </div>

                                {editingId === v.id && (
                                    <div className="capture-controls-row" style={{ marginTop: '0.6rem', flexWrap: 'wrap' }}>
                                        <input type="number" placeholder="Price PKR" value={editForm.asking_price} onChange={(e) => setEditForm({ ...editForm, asking_price: e.target.value })} style={{ width: '140px' }} />
                                        <input type="number" placeholder="Mileage km" value={editForm.mileage_km} onChange={(e) => setEditForm({ ...editForm, mileage_km: e.target.value })} style={{ width: '120px' }} />
                                        <button type="button" className="btn btn-primary btn-sm" onClick={() => saveEdit(v.id)}>Save</button>
                                        <button type="button" className="btn btn-outline btn-sm" onClick={() => setEditingId(null)}>Cancel</button>
                                    </div>
                                )}
                            </div>
                            <div className="listing-actions" style={{ flexWrap: 'wrap' }}>
                                <Link to={`/car/${v.slug}`} className="action-btn"><FaEye aria-hidden="true" /> Showroom</Link>
                                <button type="button" className="action-btn" onClick={() => openSocialPack(v.id)}>Social Pack</button>
                                <button type="button" className="action-btn" onClick={() => startEdit(v)}><FaEdit aria-hidden="true" /> Edit</button>
                                {v.status !== 'published' && v.status !== 'sold' && (
                                    <button type="button" className="action-btn success" onClick={() => changeStatus(v.id, 'published')}>
                                        <FaCheckCircle aria-hidden="true" /> Publish
                                    </button>
                                )}
                                {v.status === 'published' && (
                                    <>
                                        <button type="button" className="action-btn" onClick={() => changeStatus(v.id, 'paused')}>
                                            <FaPause aria-hidden="true" /> Pause
                                        </button>
                                        <button type="button" className="action-btn" onClick={() => reserveHold48h(v.id)}>Reserve 48h</button>
                                    </>
                                )}
                                {v.status !== 'sold' && (
                                    <button type="button" className="action-btn success" onClick={() => changeStatus(v.id, 'sold')}>
                                        Mark Sold
                                    </button>
                                )}
                                {v.status === 'draft' && (
                                    <button type="button" className="action-btn danger" onClick={() => deleteDraft(v.id)}>
                                        <FaTrash aria-hidden="true" /> Delete
                                    </button>
                                )}
                            </div>
                        </article>
                    ))}
                </div>
            )}

            {socialPack && (
                <section className="capture-card" style={{ marginTop: '1.25rem' }} aria-label="1-Click Social Syndication Pack">
                    <div className="capture-step-head">
                        <h2>1-Click Social &amp; Classifieds Syndication Pack (Stub)</h2>
                        <button type="button" className="btn btn-outline btn-sm" onClick={() => setSocialPack(null)}>Close</button>
                    </div>
                    <p><strong>EN Caption:</strong> {socialPack.caption_en}</p>
                    <p dir="rtl"><strong>UR Caption:</strong> {socialPack.caption_ur}</p>
                    <p><strong>OLX / PakWheels Summary:</strong> {socialPack.olx_pakwheels_summary}</p>
                    <span className="badge badge-tint">Reel Export: {socialPack.reel_job?.status} ({socialPack.reel_job?.format})</span>
                </section>
            )}
        </div>
    );
}

export default MyListings;
