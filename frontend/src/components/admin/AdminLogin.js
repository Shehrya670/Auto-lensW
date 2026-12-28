import React, { useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { FaEnvelope, FaLock, FaEye, FaEyeSlash, FaShieldAlt, FaArrowLeft } from 'react-icons/fa';
import { useAuth } from '../../context/AuthContext';
import { EMAIL_RE, getDefaultHome, getSafeRedirect } from '../../lib/authRedirect';
import { BrandMark } from '../brand/BrandMark';

/**
 * Dedicated Platform Administrator Sign-In Portal (/admin/login).
 * Completely separate from the public buyer/seller/dealer /login flow:
 *  - Dark Deep Forest governance console UI (no public Navbar/Footer, no Sign Up link)
 *  - Authenticates exclusively via POST /api/auth/admin/login
 *  - Rejects non-admin roles server-side (403 ADMIN_PORTAL_ONLY)
 */
function AdminLogin() {
    const [formData, setFormData] = useState({ email: '', password: '' });
    const [errors, setErrors] = useState({});
    const [loading, setLoading] = useState(false);
    const [showPwd, setShowPwd] = useState(false);
    const { user, loading: authLoading, adminLogin } = useAuth();
    const navigate = useNavigate();
    const [searchParams] = useSearchParams();

    const rawRedirect = searchParams.get('redirect');
    const safeRedirect = getSafeRedirect(rawRedirect, '/admin/dashboard');
    const adminTarget = safeRedirect.startsWith('/admin') && safeRedirect !== '/admin/login'
        ? safeRedirect
        : '/admin/dashboard';

    if (!authLoading && user) {
        if (user.user_type === 'admin') {
            return <Navigate to={adminTarget} replace />;
        }
        return <Navigate to={getDefaultHome(user)} replace />;
    }

    const handleChange = (e) => {
        const { name, value } = e.target;
        setFormData((prev) => ({ ...prev, [name]: value }));
        if (errors[name] || errors.general) {
            setErrors((prev) => ({ ...prev, [name]: '', general: '' }));
        }
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (loading) return;

        const email = formData.email.trim();
        const errs = {};
        if (!email) errs.email = 'Administrator email is required';
        else if (!EMAIL_RE.test(email)) errs.email = 'Enter a valid administrator email';
        if (!formData.password) errs.password = 'Password is required';
        if (Object.keys(errs).length) {
            setErrors(errs);
            return;
        }

        setLoading(true);
        const result = await adminLogin(email, formData.password, false);
        setLoading(false);

        if (result.success) {
            navigate(adminTarget, { replace: true });
        } else {
            setErrors({ general: result.error });
        }
    };

    return (
        <div className="admin-auth-screen">
            <div className="admin-auth-card">
                <div className="admin-auth-badge">
                    <FaShieldAlt aria-hidden="true" />
                    <span>Restricted Access • Platform Administration</span>
                </div>

                <div className="admin-auth-brand">
                    <BrandMark size={34} />
                    <div>
                        <h1>AutoLens Admin Console</h1>
                        <p>Governance, Dealership Moderation & Verification Control</p>
                    </div>
                </div>

                {errors.general && (
                    <div className="alert alert-error" role="alert">{errors.general}</div>
                )}

                <form className="auth-form" onSubmit={handleSubmit} noValidate>
                    <div className="form-group">
                        <label className="form-label" htmlFor="admin-login-email">
                            Administrator Email
                        </label>
                        <div className="input-wrapper">
                            <input
                                id="admin-login-email"
                                className={`form-input with-icon-left${errors.email ? ' error' : ''}`}
                                type="email"
                                name="email"
                                autoComplete="username"
                                value={formData.email}
                                onChange={handleChange}
                                placeholder="admin@autolens.com"
                            />
                            <FaEnvelope className="input-icon-left" aria-hidden="true" />
                        </div>
                        {errors.email && <span className="error-text">{errors.email}</span>}
                    </div>

                    <div className="form-group">
                        <label className="form-label" htmlFor="admin-login-password">
                            Administrator Password
                        </label>
                        <div className="input-wrapper">
                            <input
                                id="admin-login-password"
                                className={`form-input with-icon-left with-icon-right${errors.password ? ' error' : ''}`}
                                type={showPwd ? 'text' : 'password'}
                                name="password"
                                autoComplete="current-password"
                                value={formData.password}
                                onChange={handleChange}
                                placeholder="Enter admin password"
                            />
                            <FaLock className="input-icon-left" aria-hidden="true" />
                            <button
                                type="button"
                                className="input-icon-right"
                                onClick={() => setShowPwd(!showPwd)}
                                aria-label={showPwd ? 'Hide password' : 'Show password'}
                            >
                                {showPwd ? <FaEyeSlash aria-hidden="true" /> : <FaEye aria-hidden="true" />}
                            </button>
                        </div>
                        {errors.password && <span className="error-text">{errors.password}</span>}
                    </div>

                    <button className="btn btn-primary btn-full admin-submit-btn" type="submit" disabled={loading}>
                        <FaShieldAlt aria-hidden="true" /> {loading ? 'Verifying Admin Session…' : 'Sign In to Admin Console'}
                    </button>
                </form>

                <p className="admin-auth-notice">
                    All administrator sign-ins, private vault document views, and moderation decisions are permanently recorded in the AutoLens Audit Log.
                </p>

                <div className="admin-auth-footer">
                    <Link to="/" className="admin-back-link">
                        <FaArrowLeft aria-hidden="true" /> Return to AutoLens Public Site
                    </Link>
                    <Link to="/login" className="admin-back-link">
                        Buyer / Dealer Sign In
                    </Link>
                </div>
            </div>
        </div>
    );
}

export default AdminLogin;
