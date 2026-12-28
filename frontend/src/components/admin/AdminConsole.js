import React, { useEffect, useState, useCallback } from 'react';
import { FaCheckCircle, FaExclamationTriangle, FaGavel, FaHistory, FaShieldAlt, FaStore, FaUsers } from 'react-icons/fa';
import api from '../../api';
import AdminLayout from './AdminLayout';
import { useToast } from '../Toast';
import { formatPKR } from '../../lib/format';

/**
 * Platform Admin Moderation & Governance Console (/admin/*)
 * Covers FR-ADM-01, FR-ADM-02, FR-ADM-03 & UC-13, UC-14.
 */
function AdminConsole({ section = 'dashboard' }) {
    const toast = useToast();
    const [overview, setOverview] = useState(null);
    const [dealers, setDealers] = useState([]);
    const [users, setUsers] = useState([]);
    const [brands, setBrands] = useState([]);
    const [taxSchedules, setTaxSchedules] = useState([]);
    const [auditEntries, setAuditEntries] = useState([]);
    const [notesMap, setNotesMap] = useState({});
    const [newBrand, setNewBrand] = useState({ name: '', country: '' });
    const [error, setError] = useState('');

    const loadSection = useCallback(async () => {
        setError('');
        try {
            if (section === 'dashboard' || section === 'moderation') {
                const res = await api.get('/admin/overview');
                setOverview(res.data);
            }
            if (section === 'dealers') {
                const res = await api.get('/admin/dealers');
                setDealers(res.data.dealers || []);
            }
            if (section === 'users') {
                const res = await api.get('/admin/users');
                setUsers(res.data.users || []);
            }
            if (section === 'taxonomy') {
                const [bRes, tRes] = await Promise.all([
                    api.get('/admin/taxonomy/brands'),
                    api.get('/admin/tax-schedules'),
                ]);
                setBrands(bRes.data.brands || []);
                setTaxSchedules(tRes.data.schedules || []);
            }
            if (section === 'audit') {
                const res = await api.get('/admin/audit?page=1&limit=30');
                setAuditEntries(res.data.entries || []);
            }
        } catch (err) {
            setError(err.response?.data?.error || 'Could not load admin console data.');
        }
    }, [section]);

    useEffect(() => { loadSection(); }, [loadSection]);

    const handleModerateDealer = async (dealerId, action) => {
        const notes = notesMap[`dealer-${dealerId}`] || '';
        setError('');
        try {
            await api.post(`/admin/dealers/${dealerId}/moderate`, { action, notes: notes || undefined });
            toast.success(`Dealership ${action}d`);
            loadSection();
        } catch (err) {
            setError(err.response?.data?.error || 'Moderation action failed.');
        }
    };

    const handleResolveDispute = async (disputeId, decision) => {
        const notes = notesMap[`dispute-${disputeId}`] || `Reviewed and marked ${decision} by AutoLens Moderation.`;
        setError('');
        try {
            await api.post(`/admin/disputes/${disputeId}/resolve`, { decision, resolution_notes: notes });
            toast.success(`CV dispute marked ${decision}`);
            loadSection();
        } catch (err) {
            setError(err.response?.data?.error || 'Could not resolve dispute.');
        }
    };

    const handleResolveReport = async (reportId, decision, flagListing = false) => {
        const notes = notesMap[`report-${reportId}`] || `Report ${decision} by AutoLens Moderation.`;
        setError('');
        try {
            await api.post(`/admin/reports/${reportId}/resolve`, { decision, resolution_notes: notes, flag_listing: flagListing });
            toast.success(`Listing report ${decision}`);
            loadSection();
        } catch (err) {
            setError(err.response?.data?.error || 'Could not resolve report.');
        }
    };

    const handleToggleUser = async (u) => {
        setError('');
        try {
            await api.put(`/admin/users/${u.id}`, { is_active: !u.is_active });
            toast.success(`User ${u.is_active ? 'suspended' : 'restored'}`);
            loadSection();
        } catch (err) {
            setError(err.response?.data?.error || 'Could not update user.');
        }
    };

    const handleAddBrand = async (e) => {
        e.preventDefault();
        setError('');
        try {
            await api.post('/admin/taxonomy/brands', newBrand);
            setNewBrand({ name: '', country: '' });
            toast.success('Brand added to catalog');
            loadSection();
        } catch (err) {
            setError(err.response?.data?.error || 'Could not create brand.');
        }
    };

    const handleDeleteBrand = async (id) => {
        setError('');
        try {
            const res = await api.delete(`/admin/taxonomy/brands/${id}`);
            toast.success(res.data.mode === 'deactivated' ? 'Brand deactivated (referenced by models)' : 'Brand deleted');
            loadSection();
        } catch (err) {
            setError(err.response?.data?.error || 'Could not remove brand.');
        }
    };

    const TITLES = {
        dashboard: ['Needs Attention Queue', 'Prioritized dealership approvals, verification flags, CV disputes, and buyer reports.'],
        dealers: ['Dealership Moderation', 'Approve, reject, suspend, or revoke showroom verification with mandatory audit notes.'],
        moderation: ['Disputes & Listing Reports', 'Resolve seller CV false-positive disputes and buyer fraud reports.'],
        taxonomy: ['Catalog Taxonomy & Provincial Taxes', 'Manage car makes/models and live FBR/Excise tax schedules across Pakistan.'],
        users: ['Users & Access Governance', 'Inspect accounts, adjust roles, or suspend bad actors (self-lockout & last-admin protected).'],
        audit: ['Immutable Audit Log', 'Read-only chronological trail of all moderation, verification, and security actions.'],
    };

    const [title, subtitle] = TITLES[section] || TITLES.dashboard;

    return (
        <AdminLayout title={title} subtitle={subtitle}>
            {error && <div className="alert alert-error" role="alert">{error}</div>}

            {section === 'dashboard' && overview && (
                <>
                    <div className="stat-tiles">
                        <div className="stat-tile static"><span className="stat-num">{overview.counts?.pending_dealers ?? 0}</span><span className="stat-label">Pending Dealers</span></div>
                        <div className="stat-tile static"><span className="stat-num">{overview.counts?.flagged_vehicles ?? 0}</span><span className="stat-label">Flagged Vehicles</span></div>
                        <div className="stat-tile static"><span className="stat-num">{overview.counts?.open_disputes ?? 0}</span><span className="stat-label">Open CV Disputes</span></div>
                        <div className="stat-tile static"><span className="stat-num">{overview.counts?.open_reports ?? 0}</span><span className="stat-label">Buyer Reports</span></div>
                    </div>

                    <section className="capture-card" style={{ marginTop: '1.25rem' }}>
                        <h2><FaStore aria-hidden="true" /> Pending Dealership Verifications ({overview.queue?.pending_dealers?.length || 0})</h2>
                        {overview.queue?.pending_dealers?.length ? (
                            <table className="data-table" style={{ marginTop: '0.75rem' }}>
                                <thead><tr><th>Showroom</th><th>City</th><th>Type</th><th>Moderation Note</th><th>Actions</th></tr></thead>
                                <tbody>
                                    {overview.queue.pending_dealers.map((d) => (
                                        <tr key={d.id}>
                                            <td><strong>{d.business_name}</strong></td>
                                            <td>{d.city}</td>
                                            <td>{d.dealership_type}</td>
                                            <td>
                                                <input
                                                    aria-label={`Notes for ${d.business_name}`}
                                                    placeholder="Mandatory for reject/suspend"
                                                    value={notesMap[`dealer-${d.id}`] || ''}
                                                    onChange={(e) => setNotesMap({ ...notesMap, [`dealer-${d.id}`]: e.target.value })}
                                                />
                                            </td>
                                            <td style={{ display: 'flex', gap: '0.4rem' }}>
                                                <button type="button" className="btn btn-primary btn-sm" onClick={() => handleModerateDealer(d.id, 'approve')}>Approve</button>
                                                <button type="button" className="btn btn-outline btn-sm" onClick={() => handleModerateDealer(d.id, 'reject')}>Reject</button>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        ) : (
                            <p className="capture-hint" style={{ marginTop: '0.5rem' }}><FaCheckCircle /> No pending dealerships right now.</p>
                        )}
                    </section>
                </>
            )}

            {section === 'dealers' && (
                <div className="table-card">
                    <table className="data-table">
                        <thead><tr><th>Dealership</th><th>City</th><th>Status</th><th>Audit Notes</th><th>Actions</th></tr></thead>
                        <tbody>
                            {dealers.map((d) => (
                                <tr key={d.id}>
                                    <td><strong>{d.business_name}</strong><div className="capture-hint">{d.email}</div></td>
                                    <td>{d.city}</td>
                                    <td style={{ textTransform: 'capitalize' }}>{d.verification_status}</td>
                                    <td>
                                        <input
                                            aria-label={`Notes for ${d.business_name}`}
                                            placeholder="Reason (required for reject/suspend)"
                                            value={notesMap[`dealer-${d.id}`] || ''}
                                            onChange={(e) => setNotesMap({ ...notesMap, [`dealer-${d.id}`]: e.target.value })}
                                        />
                                    </td>
                                    <td style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                                        <button type="button" className="btn btn-primary btn-sm" onClick={() => handleModerateDealer(d.id, 'approve')}>Approve</button>
                                        <button type="button" className="btn btn-outline btn-sm" onClick={() => handleModerateDealer(d.id, 'suspend')}>Suspend</button>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}

            {section === 'moderation' && overview && (
                <div style={{ display: 'grid', gap: '1.25rem' }}>
                    <section className="capture-card">
                        <h2><FaGavel aria-hidden="true" /> Open CV False-Positive Disputes ({overview.queue?.open_disputes?.length || 0})</h2>
                        {overview.queue?.open_disputes?.length ? (
                            <table className="data-table" style={{ marginTop: '0.75rem' }}>
                                <thead><tr><th>Vehicle</th><th>Defect</th><th>Seller Reason</th><th>Decision</th></tr></thead>
                                <tbody>
                                    {overview.queue.open_disputes.map((dd) => (
                                        <tr key={dd.id}>
                                            <td>{dd.vehicle_title}</td>
                                            <td>{dd.panel_zone} ({dd.defect_type} / {dd.severity})</td>
                                            <td>{dd.reason}</td>
                                            <td style={{ display: 'flex', gap: '0.4rem' }}>
                                                <button type="button" className="btn btn-primary btn-sm" onClick={() => handleResolveDispute(dd.id, 'removed')}>Remove Defect</button>
                                                <button type="button" className="btn btn-outline btn-sm" onClick={() => handleResolveDispute(dd.id, 'upheld')}>Uphold AI</button>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        ) : <p className="capture-hint">No open CV disputes.</p>}
                    </section>

                    <section className="capture-card">
                        <h2><FaExclamationTriangle aria-hidden="true" /> Open Buyer Listing Reports ({overview.queue?.open_reports?.length || 0})</h2>
                        {overview.queue?.open_reports?.length ? (
                            <table className="data-table" style={{ marginTop: '0.75rem' }}>
                                <thead><tr><th>Vehicle</th><th>Reason</th><th>Details</th><th>Actions</th></tr></thead>
                                <tbody>
                                    {overview.queue.open_reports.map((r) => (
                                        <tr key={r.id}>
                                            <td>{r.vehicle_title}</td>
                                            <td>{r.reason}</td>
                                            <td>{r.details || '—'}</td>
                                            <td style={{ display: 'flex', gap: '0.4rem' }}>
                                                <button type="button" className="btn btn-primary btn-sm" onClick={() => handleResolveReport(r.id, 'resolved', true)}>Flag & Pause</button>
                                                <button type="button" className="btn btn-outline btn-sm" onClick={() => handleResolveReport(r.id, 'dismissed', false)}>Dismiss</button>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        ) : <p className="capture-hint">No open buyer reports.</p>}
                    </section>
                </div>
            )}

            {section === 'taxonomy' && (
                <div style={{ display: 'grid', gap: '1.25rem' }}>
                    <section className="capture-card">
                        <h2><FaShieldAlt aria-hidden="true" /> Catalog Brands ({brands.length})</h2>
                        <form className="capture-controls-row" onSubmit={handleAddBrand}>
                            <input placeholder="Brand name (e.g., Changan)" value={newBrand.name} onChange={(e) => setNewBrand({ ...newBrand, name: e.target.value })} required />
                            <input placeholder="Country" value={newBrand.country} onChange={(e) => setNewBrand({ ...newBrand, country: e.target.value })} />
                            <button type="submit" className="btn btn-primary btn-sm">Add Brand</button>
                        </form>
                        <table className="data-table">
                            <thead><tr><th>Brand</th><th>Country</th><th>Active</th><th /></tr></thead>
                            <tbody>
                                {brands.map((b) => (
                                    <tr key={b.id}>
                                        <td>{b.name}</td>
                                        <td>{b.country || '—'}</td>
                                        <td>{b.is_active !== false ? 'Active' : 'Inactive'}</td>
                                        <td><button type="button" className="btn btn-outline btn-sm" onClick={() => handleDeleteBrand(b.id)}>Deactivate / Delete</button></td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </section>

                    <section className="capture-card">
                        <h2>Provincial Tax Schedules ({taxSchedules.length})</h2>
                        <table className="data-table">
                            <thead><tr><th>Province</th><th>Type</th><th>Engine cc</th><th>Fee</th><th>WHT Filer</th><th>WHT Non-Filer</th></tr></thead>
                            <tbody>
                                {taxSchedules.map((t) => (
                                    <tr key={t.id}>
                                        <td style={{ textTransform: 'uppercase' }}>{t.province}</td>
                                        <td>{t.reg_type}</td>
                                        <td>{t.min_cc}–{t.max_cc}cc</td>
                                        <td>{formatPKR(t.registration_fee)}</td>
                                        <td>{formatPKR(t.wht_filer)}</td>
                                        <td>{formatPKR(t.wht_non_filer)}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </section>
                </div>
            )}

            {section === 'users' && (
                <div className="table-card">
                    <table className="data-table">
                        <thead><tr><th><FaUsers /> Name</th><th>Email</th><th>Role</th><th>Status</th><th /></tr></thead>
                        <tbody>
                            {users.map((u) => (
                                <tr key={u.id}>
                                    <td>{u.name}</td>
                                    <td>{u.email}</td>
                                    <td style={{ textTransform: 'capitalize' }}>{u.user_type}</td>
                                    <td>{u.is_active ? 'Active' : 'Suspended'}</td>
                                    <td>
                                        <button type="button" className="btn btn-outline btn-sm" onClick={() => handleToggleUser(u)}>
                                            {u.is_active ? 'Suspend' : 'Restore'}
                                        </button>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}

            {section === 'audit' && (
                <div className="table-card">
                    <table className="data-table">
                        <thead><tr><th><FaHistory /> Time</th><th>Actor</th><th>Action</th><th>Entity</th></tr></thead>
                        <tbody>
                            {auditEntries.map((a) => (
                                <tr key={a.id}>
                                    <td>{new Date(a.created_at).toLocaleString()}</td>
                                    <td>{a.actor_email || `User #${a.actor_user_id || 'system'}`}</td>
                                    <td><code>{a.action}</code></td>
                                    <td>{a.entity_type} #{a.entity_id}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
        </AdminLayout>
    );
}

export default AdminConsole;
