import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { FaExternalLinkAlt, FaPalette, FaUserPlus, FaUsers } from 'react-icons/fa';
import api from '../../api';
import { useDealer } from '../../context/DealerContext';
import { useToast } from '../Toast';
import DealerLayout from './DealerLayout';

/**
 * B2B Dealer Team Seats & White-Label Microsite Settings (/dealer/team)
 * Covers FR-B2B-02, FR-B2B-05 & FR-B2B-07.
 */
function DealerTeamAndBranding() {
    const { dealer } = useDealer();
    const toast = useToast();
    const [teamData, setTeamData] = useState(null);
    const [branding, setBranding] = useState({
        logo_url: '',
        banner_url: '',
        branded_plate_url: '',
        studio_theme: 'autolens_forest',
        business_hours: '',
        whatsapp_number: '',
        map_lat: '',
        map_lng: '',
    });
    const [newMember, setNewMember] = useState({ full_name: '', email: '', role: 'sales_agent', whatsapp_number: '' });
    const [error, setError] = useState('');
    const [csvMsg, setCsvMsg] = useState('');

    const exportCsv = async () => {
        setCsvMsg('');
        try {
            const res = await api.get('/dealer/inventory/export.csv', { responseType: 'blob' });
            const url = URL.createObjectURL(new Blob([res.data], { type: 'text/csv' }));
            const a = document.createElement('a');
            a.href = url;
            a.download = `autolens-inventory-${dealer.slug}.csv`;
            a.click();
            setTimeout(() => URL.revokeObjectURL(url), 2000);
            setCsvMsg('Inventory CSV downloaded.');
        } catch (err) { setError(err.response?.data?.error || 'Could not export CSV.'); }
    };

    const handleImportCsv = async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        setCsvMsg('');
        try {
            const text = await file.text();
            const lines = text.split(/\r?\n/).filter(Boolean);
            const headers = lines[0].split(',').map((h) => h.replace(/"/g, '').trim().toLowerCase());
            const rows = lines.slice(1).map((ln) => {
                const cols = ln.split(',').map((c) => c.replace(/^"|"$/g, '').trim());
                return Object.fromEntries(headers.map((h, i) => [h, cols[i]]));
            });
            const res = await api.post('/dealer/inventory/import-csv', { rows });
            setCsvMsg(`Imported ${res.data?.imported || 0} draft listing(s) from CSV.`);
        } catch (err) { setError(err.response?.data?.error || 'Could not import CSV.'); }
    };

    const loadAll = async () => {
        try {
            const [tRes, bRes] = await Promise.all([api.get('/dealer/team'), api.get('/dealer/branding')]);
            setTeamData(tRes.data);
            if (bRes.data?.branding) {
                setBranding((prev) => ({
                    ...prev,
                    ...Object.fromEntries(
                        Object.entries(bRes.data.branding).map(([k, v]) => [k, v ?? ''])
                    ),
                }));
            }
        } catch {
            setError('Could not load team and branding settings.');
        }
    };

    useEffect(() => { loadAll(); }, []);

    const handleAddMember = async (e) => {
        e.preventDefault();
        setError('');
        try {
            await api.post('/dealer/team', newMember);
            setNewMember({ full_name: '', email: '', role: 'sales_agent', whatsapp_number: '' });
            toast.success('Team seat added');
            loadAll();
        } catch (err) {
            setError(err.response?.data?.error || 'Could not add team member.');
        }
    };

    const handleToggleMember = async (member) => {
        try {
            await api.put(`/dealer/team/${member.id}`, { is_active: !member.is_active });
            loadAll();
        } catch (err) {
            setError(err.response?.data?.error || 'Could not update team member.');
        }
    };

    const handleSaveBranding = async (e) => {
        e.preventDefault();
        setError('');
        try {
            const payload = {
                business_hours: branding.business_hours || undefined,
                whatsapp_number: branding.whatsapp_number || undefined,
                map_lat: branding.map_lat !== '' ? Number(branding.map_lat) : undefined,
                map_lng: branding.map_lng !== '' ? Number(branding.map_lng) : undefined,
            };
            if (teamData?.entitlements?.white_label_enabled) {
                payload.logo_url = branding.logo_url || undefined;
                payload.banner_url = branding.banner_url || undefined;
                payload.branded_plate_url = branding.branded_plate_url || undefined;
                payload.studio_theme = branding.studio_theme;
            }
            await api.put('/dealer/branding', payload);
            toast.success('Storefront & branding saved');
            loadAll();
        } catch (err) {
            setError(err.response?.data?.error || 'Could not save branding settings.');
        }
    };

    const entitlements = teamData?.entitlements || { tier: 'starter', seat_limit: 2, white_label_enabled: false };

    return (
        <DealerLayout
            title="Team & White-Label Storefront"
            subtitle="Manage sales agent seats, WhatsApp routing, and your public AutoLens Virtual Showroom."
        >
            {error && <div className="alert alert-error" role="alert">{error}</div>}

            <div className="status-strip" style={{ marginBottom: '1.25rem' }}>
                <div><dt>Subscription Plan</dt><dd style={{ textTransform: 'capitalize' }}>{entitlements.tier}</dd></div>
                <div><dt>Active Team Seats</dt><dd>{teamData?.active_seats ?? 0} / {entitlements.seat_limit}</dd></div>
                <div><dt>White-Label Branding</dt><dd>{entitlements.white_label_enabled ? 'Enabled' : 'Starter (Upgrade for Pro)'}</dd></div>
                <div>
                    <dt>Public Microsite</dt>
                    <dd>
                        <Link to={`/dealer/${dealer.slug}`} className="btn-link">
                            /dealer/{dealer.slug} <FaExternalLinkAlt aria-hidden="true" />
                        </Link>
                    </dd>
                </div>
            </div>

            <section className="capture-card" style={{ marginBottom: '1.25rem' }}>
                <div className="capture-step-head">
                    <h2>Bulk CSV Inventory Sync</h2>
                    <div className="capture-controls-row">
                        <button type="button" className="btn btn-outline btn-sm" onClick={exportCsv}>Export CSV</button>
                        <label className="btn btn-primary btn-sm" style={{ cursor: 'pointer', margin: 0 }}>
                            Import CSV
                            <input type="file" accept=".csv,text/csv" style={{ display: 'none' }} onChange={handleImportCsv} />
                        </label>
                    </div>
                </div>
                <p className="capture-hint">Columns supported: make, model, variant_name, model_year, city, asking_price, mileage_km. Imported units start as drafts awaiting 3D capture.</p>
                {csvMsg && <div className="alert alert-success" role="status">{csvMsg}</div>}
            </section>

            <section className="capture-card" style={{ marginBottom: '1.25rem' }}>
                <h2><FaUsers aria-hidden="true" /> Dealership Team Seats</h2>
                <form className="capture-form-grid" onSubmit={handleAddMember} style={{ marginTop: '0.75rem' }}>
                    <label className="field">
                        <span>Agent Full Name *</span>
                        <input value={newMember.full_name} onChange={(e) => setNewMember({ ...newMember, full_name: e.target.value })} required />
                    </label>
                    <label className="field">
                        <span>Email *</span>
                        <input type="email" value={newMember.email} onChange={(e) => setNewMember({ ...newMember, email: e.target.value })} required />
                    </label>
                    <label className="field">
                        <span>WhatsApp (+92)</span>
                        <input value={newMember.whatsapp_number} onChange={(e) => setNewMember({ ...newMember, whatsapp_number: e.target.value })} placeholder="+92 300 0000000" />
                    </label>
                    <label className="field">
                        <span>Role</span>
                        <select value={newMember.role} onChange={(e) => setNewMember({ ...newMember, role: e.target.value })}>
                            <option value="sales_agent">Sales Agent</option>
                            <option value="owner">Owner / Manager</option>
                        </select>
                    </label>
                    <div style={{ alignSelf: 'end' }}>
                        <button type="submit" className="btn btn-primary btn-sm"><FaUserPlus aria-hidden="true" /> Add Seat</button>
                    </div>
                </form>

                {teamData?.members?.length > 0 && (
                    <table className="data-table" style={{ marginTop: '1rem' }}>
                        <thead>
                            <tr><th>Name</th><th>Email</th><th>Role</th><th>WhatsApp</th><th>Status</th><th /></tr>
                        </thead>
                        <tbody>
                            {teamData.members.map((m) => (
                                <tr key={m.id}>
                                    <td>{m.full_name}</td>
                                    <td>{m.email}</td>
                                    <td>{m.role}</td>
                                    <td>{m.whatsapp_number || '—'}</td>
                                    <td>{m.is_active ? 'Active' : 'Inactive'}</td>
                                    <td>
                                        <button type="button" className="btn btn-outline btn-sm" onClick={() => handleToggleMember(m)}>
                                            {m.is_active ? 'Deactivate' : 'Activate'}
                                        </button>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                )}
            </section>

            <section className="capture-card">
                <h2><FaPalette aria-hidden="true" /> Virtual Showroom & White-Label Settings</h2>
                <form className="capture-form-grid" onSubmit={handleSaveBranding} style={{ marginTop: '0.75rem' }}>
                    <label className="field">
                        <span>Business Hours</span>
                        <input value={branding.business_hours} onChange={(e) => setBranding({ ...branding, business_hours: e.target.value })} placeholder="Mon–Sat 10am–8pm" />
                    </label>
                    <label className="field">
                        <span>Showroom WhatsApp</span>
                        <input value={branding.whatsapp_number} onChange={(e) => setBranding({ ...branding, whatsapp_number: e.target.value })} placeholder="+92 300 1234567" />
                    </label>
                    <label className="field">
                        <span>Map Latitude</span>
                        <input type="number" step="any" value={branding.map_lat} onChange={(e) => setBranding({ ...branding, map_lat: e.target.value })} placeholder="33.6844" />
                    </label>
                    <label className="field">
                        <span>Map Longitude</span>
                        <input type="number" step="any" value={branding.map_lng} onChange={(e) => setBranding({ ...branding, map_lng: e.target.value })} placeholder="73.0479" />
                    </label>
                    <label className="field">
                        <span>White-Label Logo URL (Pro)</span>
                        <input value={branding.logo_url} onChange={(e) => setBranding({ ...branding, logo_url: e.target.value })} disabled={!entitlements.white_label_enabled} />
                    </label>
                    <label className="field">
                        <span>Showroom Banner URL (Pro)</span>
                        <input value={branding.banner_url} onChange={(e) => setBranding({ ...branding, banner_url: e.target.value })} disabled={!entitlements.white_label_enabled} />
                    </label>
                    <label className="field">
                        <span>Studio Backdrop Theme (Pro)</span>
                        <select value={branding.studio_theme} onChange={(e) => setBranding({ ...branding, studio_theme: e.target.value })} disabled={!entitlements.white_label_enabled}>
                            <option value="autolens_forest">AutoLens Forest (Standard)</option>
                            <option value="showroom_ivory">Showroom Ivory</option>
                            <option value="midnight_studio">Midnight Studio</option>
                        </select>
                    </label>
                    <div style={{ alignSelf: 'end' }}>
                        <button type="submit" className="btn btn-primary btn-sm">Save Storefront Settings</button>
                    </div>
                </form>
            </section>
        </DealerLayout>
    );
}

export default DealerTeamAndBranding;
