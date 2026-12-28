import React, { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { FaEnvelope, FaLock, FaEye, FaEyeSlash } from 'react-icons/fa';
import { EMAIL_RE, getRoleSafeRedirect, getSafeRedirect } from '../lib/authRedirect';

function Login() {
    const [formData, setFormData] = useState({ email: '', password: '' });
    const [errors, setErrors] = useState({});
    const [loading, setLoading] = useState(false);
    const [showPwd, setShowPwd] = useState(false);
    const [rememberMe, setRememberMe] = useState(false);
    const { user, loading: authLoading, login } = useAuth();
    const navigate = useNavigate();
    const location = useLocation();
    const [searchParams] = useSearchParams();

    const rawRedirect = searchParams.get('redirect');
    const safeRedirectParam = getSafeRedirect(rawRedirect, '');

    if (!authLoading && user) {
        return <Navigate to={getRoleSafeRedirect(rawRedirect, user)} replace />;
    }

    const passwordResetMessage = location.state?.passwordReset
        ? (location.state.message || 'Your password has been updated. Sign in with your new password.')
        : '';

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
        if (!email) errs.email = 'Email is required';
        else if (!EMAIL_RE.test(email)) errs.email = 'Please enter a valid email address';
        if (!formData.password) errs.password = 'Password is required';
        if (Object.keys(errs).length) {
            setErrors(errs);
            return;
        }

        setLoading(true);
        const result = await login(email, formData.password, rememberMe);
        setLoading(false);
        if (result.success) {
            navigate(getRoleSafeRedirect(rawRedirect, result.user), { replace: true });
        } else {
            setErrors({ general: result.error });
        }
    };

    const signupLink = safeRedirectParam
        ? `/signup?redirect=${encodeURIComponent(safeRedirectParam)}`
        : '/signup';

    return (
        <div className="auth-container">
            <div className="auth-card">
                <h2>Welcome Back</h2>
                <p className="auth-subtitle">Sign in to your AutoLens account</p>

                {passwordResetMessage && !errors.general && (
                    <div className="alert alert-success" role="status">{passwordResetMessage}</div>
                )}

                {errors.general && (
                    <div className="alert alert-error" role="alert">{errors.general}</div>
                )}

                <form className="auth-form" onSubmit={handleSubmit} noValidate>
                    <div className="form-group">
                        <label className="form-label" htmlFor="login-email">
                            <FaEnvelope style={{ marginRight: '0.3rem' }} aria-hidden="true" />Email
                        </label>
                        <div className="input-wrapper">
                            <input
                                id="login-email"
                                className={`form-input with-icon-left${errors.email ? ' error' : ''}`}
                                type="email"
                                name="email"
                                autoComplete="email"
                                value={formData.email}
                                onChange={handleChange}
                                placeholder="you@example.com"
                            />
                            <FaEnvelope className="input-icon-left" aria-hidden="true" />
                        </div>
                        {errors.email && <span className="error-text">{errors.email}</span>}
                    </div>

                    <div className="form-group">
                        <label className="form-label" htmlFor="login-password">
                            <FaLock style={{ marginRight: '0.3rem' }} aria-hidden="true" />Password
                        </label>
                        <div className="input-wrapper">
                            <input
                                id="login-password"
                                className={`form-input with-icon-left with-icon-right${errors.password ? ' error' : ''}`}
                                type={showPwd ? 'text' : 'password'}
                                name="password"
                                autoComplete="current-password"
                                value={formData.password}
                                onChange={handleChange}
                                placeholder="Your password"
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

                    <div className="form-options">
                        <label className="remember-me">
                            <input
                                type="checkbox"
                                checked={rememberMe}
                                onChange={(e) => setRememberMe(e.target.checked)}
                            /> Remember me
                        </label>
                        <Link
                            to="/forgot-password"
                            state={{ email: formData.email.trim() }}
                            className="forgot-password"
                        >
                            Forgot password?
                        </Link>
                    </div>

                    <button className="btn btn-primary btn-full" type="submit" disabled={loading}>
                        {loading ? 'Signing in…' : 'Sign In'}
                    </button>
                </form>

                <p className="auth-footer">
                    Don't have an account? <Link to={signupLink}>Create one</Link>
                </p>
                <p className="auth-footer" style={{ marginTop: '0.5rem', fontSize: '0.82rem' }}>
                    Platform Administrator? <Link to="/admin/login">Sign in via Admin Console</Link>
                </p>
            </div>
        </div>
    );
}

export default Login;
