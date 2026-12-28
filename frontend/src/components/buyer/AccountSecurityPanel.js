import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { FaDownload, FaShieldAlt, FaSignOutAlt, FaTrash } from 'react-icons/fa';
import api from '../../api';
import { useAuth } from '../../context/AuthContext';

/**
 * Account Security, Session Revocation, Data Export & Permanent Deletion Panel
 * (FR-ACC-04 / FR-ACC-05).
 */
function AccountSecurityPanel() {
    const { user, logout } = useAuth();
    const navigate = useNavigate();
    const [busy, setBusy] = useState('');
    const [msg, setMsg] = useState('');
    const [err, setErr] = useState('');

    const handleSignOutAll = async () => {
        setBusy('signout');
        setErr('');
        setMsg('');
        try {
            await api.post('/auth/signout-all');
            setMsg('All active sessions have been revoked. Redirecting to sign in…');
            setTimeout(() => { logout(); navigate('/login'); }, 800);
        } catch (e) {
            setErr(e.response?.data?.error || 'Could not revoke sessions.');
        } finally {
            setBusy('');
        }
    };

    const handleExport = async () => {
        setBusy('export');
        setErr('');
        setMsg('');
        try {
            const res = await api.get('/auth/export');
            const blob = new Blob([JSON.stringify(res.data, null, 2)], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `autolens-data-export-${user?.id || 'me'}.json`;
            a.click();
            URL.revokeObjectURL(url);
            setMsg('Personal data export downloaded (JSON).');
        } catch (e) {
            setErr(e.response?.data?.error || 'Could not export account data.');
        } finally {
            setBusy('');
        }
    };

    const handleDelete = async () => {
        if (!window.confirm('Permanently delete your AutoLens account and all personal data? This cannot be undone.')) return;
        setBusy('delete');
        setErr('');
        try {
            await api.delete('/auth/account');
            logout();
            navigate('/');
        } catch (e) {
            setErr(e.response?.data?.error || 'Could not delete account.');
            setBusy('');
        }
    };

    return (
        <section className="capture-card" style={{ marginTop: '1.25rem' }}>
            <h3 style={{ marginTop: 0, display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                <FaShieldAlt aria-hidden="true" /> Security &amp; Privacy Controls
            </h3>
            {err && <div className="alert alert-error" role="alert">{err}</div>}
            {msg && <div className="alert alert-success" role="status">{msg}</div>}
            <div className="capture-controls-row" style={{ flexWrap: 'wrap', marginTop: '0.6rem' }}>
                <button type="button" className="btn btn-outline btn-sm" disabled={Boolean(busy)} onClick={handleSignOutAll}>
                    <FaSignOutAlt aria-hidden="true" /> {busy === 'signout' ? 'Revoking…' : 'Sign Out All Devices'}
                </button>
                <button type="button" className="btn btn-outline btn-sm" disabled={Boolean(busy)} onClick={handleExport}>
                    <FaDownload aria-hidden="true" /> {busy === 'export' ? 'Exporting…' : 'Export My Data (JSON)'}
                </button>
                {user?.user_type !== 'admin' && (
                    <button type="button" className="btn btn-outline btn-sm" style={{ color: '#B42318', borderColor: '#B42318' }} disabled={Boolean(busy)} onClick={handleDelete}>
                        <FaTrash aria-hidden="true" /> {busy === 'delete' ? 'Deleting…' : 'Delete Account'}
                    </button>
                )}
            </div>
        </section>
    );
}

export default AccountSecurityPanel;
