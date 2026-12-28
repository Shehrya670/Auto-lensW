import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { FaDownload, FaIdCard, FaMobileAlt, FaShieldAlt, FaSignOutAlt, FaTrash } from 'react-icons/fa';
import api from '../../api';
import { useAuth } from '../../context/AuthContext';

/**
 * Account Security, Phone/WhatsApp OTP, Seller CNIC KYC, Active Devices,
 * Data Export & Permanent Deletion Panel (FR-AUTH-06, FR-AUTH-08, FR-AUTH-09).
 */
function AccountSecurityPanel() {
    const { user, logout } = useAuth();
    const navigate = useNavigate();
    const [busy, setBusy] = useState('');
    const [msg, setMsg] = useState('');
    const [err, setErr] = useState('');

    // Phone/WhatsApp OTP
    const [otpPhone, setOtpPhone] = useState(user?.phone || '');
    const [otpCode, setOtpCode] = useState('');
    const [otpSent, setOtpSent] = useState(false);

    // KYC
    const [kycForm, setKycForm] = useState({ cnic: '', full_name_on_cnic: user?.name || '' });

    // Active Devices
    const [devices, setDevices] = useState([]);

    useEffect(() => {
        if (!user) return;
        api.get('/auth/devices').then((r) => setDevices(r.data?.devices || [])).catch(() => {});
    }, [user]);

    const requestOtp = async () => {
        setErr(''); setMsg('');
        try {
            const res = await api.post('/auth/otp/request', { phone: otpPhone, channel: 'whatsapp_otp' });
            setOtpSent(true);
            setMsg(`${res.data?.message}${res.data?.dev_code ? ` (Dev OTP: ${res.data.dev_code})` : ''}`);
        } catch (e) { setErr(e.response?.data?.error || 'Could not request OTP.'); }
    };

    const verifyOtp = async () => {
        setErr(''); setMsg('');
        try {
            await api.post('/auth/otp/verify', { phone: otpPhone, code: otpCode });
            setMsg('Phone/WhatsApp verified!');
            setOtpSent(false);
        } catch (e) { setErr(e.response?.data?.error || 'Invalid OTP code.'); }
    };

    const submitKyc = async (e) => {
        e.preventDefault();
        setErr(''); setMsg('');
        try {
            await api.post('/auth/kyc/submit', kycForm);
            setMsg('ID verification submitted to private admin vault for review.');
            setKycForm({ cnic: '', full_name_on_cnic: user?.name || '' });
        } catch (er) { setErr(er.response?.data?.error || 'Could not submit KYC.'); }
    };

    const handleSignOutAll = async () => {
        setBusy('signout'); setErr(''); setMsg('');
        try {
            await api.post('/auth/signout-all');
            setMsg('All active sessions have been revoked. Redirecting to sign in…');
            setTimeout(() => { logout(); navigate('/login'); }, 800);
        } catch (e) { setErr(e.response?.data?.error || 'Could not revoke sessions.'); }
        finally { setBusy(''); }
    };

    const handleExport = async () => {
        setBusy('export'); setErr(''); setMsg('');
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
        } catch (e) { setErr(e.response?.data?.error || 'Could not export account data.'); }
        finally { setBusy(''); }
    };

    const handleDelete = async () => {
        if (!window.confirm('Permanently delete your AutoLens account and all personal data? This cannot be undone.')) return;
        setBusy('delete'); setErr('');
        try {
            await api.delete('/auth/account');
            logout();
            navigate('/');
        } catch (e) { setErr(e.response?.data?.error || 'Could not delete account.'); setBusy(''); }
    };

    return (
        <section className="capture-card" style={{ marginTop: '1.25rem' }}>
            <h3 style={{ marginTop: 0, display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                <FaShieldAlt aria-hidden="true" /> Security, Verification &amp; Privacy Controls
            </h3>
            {err && <div className="alert alert-error" role="alert">{err}</div>}
            {msg && <div className="alert alert-success" role="status">{msg}</div>}

            <div className="cert-section-box" style={{ marginTop: '0.75rem' }}>
                <h4 style={{ margin: '0 0 0.45rem' }}><FaMobileAlt aria-hidden="true" /> Phone / WhatsApp OTP Verification</h4>
                <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
                    <input placeholder="+92 300 1234567" value={otpPhone} onChange={(e) => setOtpPhone(e.target.value)} />
                    <button type="button" className="btn btn-outline btn-sm" onClick={requestOtp}>Send OTP</button>
                    {otpSent && (
                        <>
                            <input placeholder="6-digit code" value={otpCode} onChange={(e) => setOtpCode(e.target.value)} style={{ width: 130 }} />
                            <button type="button" className="btn btn-primary btn-sm" onClick={verifyOtp}>Verify Code</button>
                        </>
                    )}
                </div>
            </div>

            <form onSubmit={submitKyc} className="cert-section-box" style={{ marginTop: '0.75rem' }}>
                <h4 style={{ margin: '0 0 0.45rem' }}><FaIdCard aria-hidden="true" /> Seller Identity KYC (Private Vault Only)</h4>
                <p className="capture-hint">Earns the ID-Verified Seller badge once approved by Admin. CNIC is hashed &amp; masked — never shown publicly.</p>
                <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
                    <input placeholder="Full name on CNIC" value={kycForm.full_name_on_cnic} onChange={(e) => setKycForm({ ...kycForm, full_name_on_cnic: e.target.value })} required />
                    <input placeholder="CNIC (e.g., 61101-1234567-1)" value={kycForm.cnic} onChange={(e) => setKycForm({ ...kycForm, cnic: e.target.value })} required />
                    <button type="submit" className="btn btn-outline btn-sm">Submit KYC</button>
                </div>
            </form>

            {devices.length > 0 && (
                <div className="cert-section-box" style={{ marginTop: '0.75rem' }}>
                    <h4 style={{ margin: '0 0 0.35rem' }}>Registered Devices ({devices.length})</h4>
                    <div className="hotspot-chip-list">
                        {devices.map((d) => (
                            <span key={d.id} className="badge badge-tint">
                                {d.platform} · {d.device_name || 'Device'} ({d.is_active ? 'active' : 'revoked'})
                            </span>
                        ))}
                    </div>
                </div>
            )}

            <div className="capture-controls-row" style={{ flexWrap: 'wrap', marginTop: '0.85rem' }}>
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
