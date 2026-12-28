import React, { useEffect, useState } from 'react';
import { FaBell, FaPlus, FaTrash } from 'react-icons/fa';
import api from '../../api';
import BuyerLayout from './BuyerLayout';
import { useToast } from '../Toast';

/**
 * Buyer Saved Searches & Price-Drop Alerts Manager (/buyer/alerts)
 * Covers Module G: FR-MKT-06 & UC-12 (max 10 saved searches, instant/daily cadence).
 */
function BuyerAlerts() {
    const toast = useToast();
    const [searches, setSearches] = useState([]);
    const [limit, setLimit] = useState(10);
    const [form, setForm] = useState({ name: '', make: '', city: '', max_price: '', min_grade: '', frequency: 'instant' });
    const [error, setError] = useState('');

    const load = async () => {
        try {
            const res = await api.get('/saved-searches');
            setSearches(res.data.saved_searches || []);
            if (res.data.limit) setLimit(res.data.limit);
        } catch {
            setError('Could not load your saved searches.');
        }
    };

    useEffect(() => { load(); }, []);

    const handleCreate = async (e) => {
        e.preventDefault();
        setError('');
        try {
            const filters = {};
            if (form.make.trim()) filters.make = form.make.trim();
            if (form.city.trim()) filters.city = form.city.trim();
            if (form.max_price) filters.max_price = Number(form.max_price);
            if (form.min_grade) filters.min_grade = Number(form.min_grade);

            await api.post('/saved-searches', {
                name: form.name.trim(),
                filters,
                frequency: form.frequency,
            });
            setForm({ name: '', make: '', city: '', max_price: '', min_grade: '', frequency: 'instant' });
            toast.success('Saved search alert created');
            load();
        } catch (err) {
            setError(err.response?.data?.error || 'Could not create saved search.');
        }
    };

    const handleToggle = async (item) => {
        try {
            await api.put(`/saved-searches/${item.id}`, { is_active: !item.is_active });
            load();
        } catch {
            setError('Could not update alert status.');
        }
    };

    const handleDelete = async (id) => {
        try {
            await api.delete(`/saved-searches/${id}`);
            toast.success('Saved search removed');
            load();
        } catch {
            setError('Could not delete saved search.');
        }
    };

    return (
        <BuyerLayout
            title="Saved Search & Price-Drop Alerts"
            subtitle={`Get notified when new verified 3D cars match your criteria or drop by ≥1% (${searches.length}/${limit} active).`}
        >
            {error && <div className="alert alert-error" role="alert">{error}</div>}

            <form className="capture-card" onSubmit={handleCreate} style={{ marginBottom: '1.25rem' }}>
                <h2><FaBell aria-hidden="true" /> Create New Alert</h2>
                <div className="capture-form-grid" style={{ marginTop: '0.75rem' }}>
                    <label className="field">
                        <span>Alert Name *</span>
                        <input
                            placeholder="e.g., Islamabad Grade 4.5 Hybrid"
                            value={form.name}
                            onChange={(e) => setForm({ ...form, name: e.target.value })}
                            required
                        />
                    </label>
                    <label className="field">
                        <span>Make</span>
                        <input placeholder="Toyota, Daihatsu, Honda…" value={form.make} onChange={(e) => setForm({ ...form, make: e.target.value })} />
                    </label>
                    <label className="field">
                        <span>City</span>
                        <input placeholder="Islamabad, Lahore, Karachi…" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} />
                    </label>
                    <label className="field">
                        <span>Max Budget (PKR)</span>
                        <input type="number" min="100000" placeholder="7000000" value={form.max_price} onChange={(e) => setForm({ ...form, max_price: e.target.value })} />
                    </label>
                    <label className="field">
                        <span>Min JDM Auction Grade</span>
                        <select value={form.min_grade} onChange={(e) => setForm({ ...form, min_grade: e.target.value })}>
                            <option value="">Any Grade</option>
                            <option value="4">4.0+</option>
                            <option value="4.5">4.5+</option>
                        </select>
                    </label>
                    <label className="field">
                        <span>Cadence</span>
                        <select value={form.frequency} onChange={(e) => setForm({ ...form, frequency: e.target.value })}>
                            <option value="instant">Instant (24h anti-spam dedup)</option>
                            <option value="daily">Daily Digest</option>
                        </select>
                    </label>
                </div>
                <div className="capture-controls-row" style={{ marginTop: '0.85rem' }}>
                    <button type="submit" className="btn btn-primary btn-sm"><FaPlus aria-hidden="true" /> Save Alert</button>
                </div>
            </form>

            {searches.length === 0 ? (
                <div className="empty-state compact">
                    <h3>No saved search alerts yet</h3>
                    <p>Create an alert above to get notified when matching verified 3D vehicles go live or drop in price.</p>
                </div>
            ) : (
                <div className="table-card">
                    <table className="data-table">
                        <thead>
                            <tr><th>Alert</th><th>Criteria</th><th>Cadence</th><th>Status</th><th /></tr>
                        </thead>
                        <tbody>
                            {searches.map((s) => (
                                <tr key={s.id}>
                                    <td><strong>{s.name}</strong></td>
                                    <td>
                                        {Object.entries(s.filters || {})
                                            .map(([k, v]) => `${k.replace(/_/g, ' ')}: ${v}`)
                                            .join(' · ') || 'All 3D Vehicles'}
                                    </td>
                                    <td style={{ textTransform: 'capitalize' }}>{s.frequency}</td>
                                    <td>{s.is_active ? 'Active' : 'Paused'}</td>
                                    <td style={{ display: 'flex', gap: '0.4rem' }}>
                                        <button type="button" className="btn btn-outline btn-sm" onClick={() => handleToggle(s)}>
                                            {s.is_active ? 'Pause' : 'Resume'}
                                        </button>
                                        <button type="button" className="btn btn-outline btn-sm" onClick={() => handleDelete(s.id)} aria-label={`Delete ${s.name}`}>
                                            <FaTrash aria-hidden="true" />
                                        </button>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
        </BuyerLayout>
    );
}

export default BuyerAlerts;
