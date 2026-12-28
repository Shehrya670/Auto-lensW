import React, { useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { FaUser, FaEnvelope, FaLock, FaPhone, FaEye, FaEyeSlash, FaShoppingCart, FaTag, FaStore } from 'react-icons/fa';
import {
    EMAIL_RE,
    getRoleSafeRedirect,
    getPasswordStrength,
    getSafeRedirect,
    PASSWORD_STRENGTH_COLORS,
    PASSWORD_STRENGTH_LABELS,
} from '../lib/authRedirect';

const USER_TYPES = [
    { value: 'buyer',  icon: <FaShoppingCart aria-hidden="true" />, label: 'Buyer' },
    { value: 'seller', icon: <FaTag aria-hidden="true" />,          label: 'Seller' },
    { value: 'dealer', icon: <FaStore aria-hidden="true" />,        label: 'Dealer' },
];

const isValidPhone = (raw) => {
    const trimmed = raw.trim();
    if (trimmed.length > 20) return false;
    const compact = trimmed.replace(/[\s().-]/g, '');
    return /^\+?\d{10,15}$/.test(compact);
};

function Signup() {
    const [searchParams] = useSearchParams();
    const initialRole = USER_TYPES.some((t) => t.value === searchParams.get('role'))
        ? searchParams.get('role')
        : 'buyer';
    const [formData, setFormData] = useState({
        name: '',
        email: '',
        password: '',
        confirmPassword: '',
        phone: '',
        user_type: initialRole,
    });
    const [errors, setErrors] = useState({});
    const [loading, setLoading] = useState(false);
    const [showPwd, setShowPwd] = useState(false);
    const [showConfirmPwd, setShowConfirmPwd] = useState(false);
    const { user, loading: authLoading, signup } = useAuth();
    const navigate = useNavigate();

    const rawRedirect = searchParams.get('redirect');
    const safeRedirectParam = getSafeRedirect(rawRedirect, '');

    if (!authLoading && user) {
        return <Navigate to={getRoleSafeRedirect(rawRedirect, user)} replace />;
    }

    const handleChange = (e) => {
        const { name, value } = e.target;
        setFormData((prev) => ({ ...prev, [name]: value }));
        if (errors[name] || errors.general) {
            setErrors((prev) => ({ ...prev, [name]: '', general: '' }));
        }
    };

    const validate = () => {
        const e = {};
        const name = formData.name.trim();
        const email = formData.email.trim();
        const phone = formData.phone.trim();

        if (!name) e.name = 'Name is required';
        else if (name.length < 2) e.name = 'Name must be at least 2 characters';
        else if (name.length > 100) e.name = 'Name must be 100 characters or fewer';

        if (!email) e.email = 'Email is required';
        else if (email.length > 100) e.email = 'Email is too long';
        else if (!EMAIL_RE.test(email)) e.email = 'Please enter a valid email address';

        if (!formData.password) e.password = 'Password is required';
        else if (formData.password.length < 6) e.password = 'Password must be at least 6 characters';
        else if (formData.password.length > 128) e.password = 'Password must be 128 characters or fewer';
        else if (!/(?=.*[A-Za-z])(?=.*\d)/.test(formData.password)) {
            e.password = 'Must include at least one letter and one number';
        }

        if (!formData.confirmPassword) e.confirmPassword = 'Please confirm your password';
        else if (formData.password !== formData.confirmPassword) e.confirmPassword = 'Passwords do not match';

        if (phone && !isValidPhone(phone)) e.phone = 'Please enter a valid phone number';
        return e;
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (loading) return;

        const errs = validate();
        if (Object.keys(errs).length) {
            setErrors(errs);
            return;
        }

        setLoading(true);
        const payload = {
            name: formData.name.trim(),
            email: formData.email.trim(),
            password: formData.password,
            user_type: formData.user_type,
        };
        if (formData.phone.trim()) payload.phone = formData.phone.trim();

        const result = await signup(payload);
        setLoading(false);
        if (result.success) {
            navigate(getRoleSafeRedirect(rawRedirect, result.user), { replace: true });
        } else {
            setErrors({ general: result.error });
        }
    };

    const strength = getPasswordStrength(formData.password);
    const loginLink = safeRedirectParam
        ? `/login?redirect=${encodeURIComponent(safeRedirectParam)}`
        : '/login';

    return (
        <div className="auth-container">
            <div className="auth-card">
                <h2>Create Account</h2>
                <p className="auth-subtitle">Join AutoLens — it's free</p>

                {errors.general && (
                    <div className="alert alert-error" role="alert">{errors.general}</div>
                )}

                <form className="auth-form" onSubmit={handleSubmit} noValidate>
                    <div className="form-group">
                        <label className="form-label" htmlFor="signup-name">
                            <FaUser style={{ marginRight: '0.3rem' }} aria-hidden="true" />Full Name
                        </label>
                        <div className="input-wrapper">
                            <input
                                id="signup-name"
                                className={`form-input with-icon-left${errors.name ? ' error' : ''}`}
                                type="text"
                                name="name"
                                autoComplete="name"
                                value={formData.name}
                                onChange={handleChange}
                                placeholder="John Doe"
                            />
                            <FaUser className="input-icon-left" aria-hidden="true" />
                        </div>
                        {errors.name && <span className="error-text">{errors.name}</span>}
                    </div>

                    <div className="form-group">
                        <label className="form-label" htmlFor="signup-email">
                            <FaEnvelope style={{ marginRight: '0.3rem' }} aria-hidden="true" />Email
                        </label>
                        <div className="input-wrapper">
                            <input
                                id="signup-email"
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
                        <label className="form-label" htmlFor="signup-phone">
                            <FaPhone style={{ marginRight: '0.3rem' }} aria-hidden="true" />Phone (optional)
                        </label>
                        <div className="input-wrapper">
                            <input
                                id="signup-phone"
                                className={`form-input with-icon-left${errors.phone ? ' error' : ''}`}
                                type="tel"
                                name="phone"
                                autoComplete="tel"
                                value={formData.phone}
                                onChange={handleChange}
                                placeholder="+92 300 0000000"
                            />
                            <FaPhone className="input-icon-left" aria-hidden="true" />
                        </div>
                        {errors.phone && <span className="error-text">{errors.phone}</span>}
                    </div>

                    <div className="form-group">
                        <span className="form-label">I want to</span>
                        <div className="user-type-grid">
                            {USER_TYPES.map((t) => (
                                <label key={t.value} className={`user-type-card${formData.user_type === t.value ? ' selected' : ''}`}>
                                    <input
                                        type="radio"
                                        name="user_type"
                                        value={t.value}
                                        checked={formData.user_type === t.value}
                                        onChange={handleChange}
                                    />
                                    <div className="user-type-icon">{t.icon}</div>
                                    <div className="user-type-label">{t.label}</div>
                                </label>
                            ))}
                        </div>
                    </div>

                    <div className="form-group">
                        <label className="form-label" htmlFor="signup-password">
                            <FaLock style={{ marginRight: '0.3rem' }} aria-hidden="true" />Password
                        </label>
                        <div className="input-wrapper">
                            <input
                                id="signup-password"
                                className={`form-input with-icon-left with-icon-right${errors.password ? ' error' : ''}`}
                                type={showPwd ? 'text' : 'password'}
                                name="password"
                                autoComplete="new-password"
                                value={formData.password}
                                onChange={handleChange}
                                placeholder="Create a password"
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
                        {formData.password && (
                            <>
                                <div className="strength-bar">
                                    <div
                                        className="strength-bar-fill"
                                        style={{
                                            width: `${(strength / 5) * 100}%`,
                                            background: PASSWORD_STRENGTH_COLORS[strength],
                                        }}
                                    />
                                </div>
                                <div className="strength-text">{PASSWORD_STRENGTH_LABELS[strength]}</div>
                            </>
                        )}
                        {errors.password && <span className="error-text">{errors.password}</span>}
                    </div>

                    <div className="form-group">
                        <label className="form-label" htmlFor="signup-confirm-password">
                            <FaLock style={{ marginRight: '0.3rem' }} aria-hidden="true" />Confirm Password
                        </label>
                        <div className="input-wrapper">
                            <input
                                id="signup-confirm-password"
                                className={`form-input with-icon-left with-icon-right${errors.confirmPassword ? ' error' : ''}`}
                                type={showConfirmPwd ? 'text' : 'password'}
                                name="confirmPassword"
                                autoComplete="new-password"
                                value={formData.confirmPassword}
                                onChange={handleChange}
                                placeholder="Repeat password"
                            />
                            <FaLock className="input-icon-left" aria-hidden="true" />
                            <button
                                type="button"
                                className="input-icon-right"
                                onClick={() => setShowConfirmPwd(!showConfirmPwd)}
                                aria-label={showConfirmPwd ? 'Hide confirm password' : 'Show confirm password'}
                            >
                                {showConfirmPwd ? <FaEyeSlash aria-hidden="true" /> : <FaEye aria-hidden="true" />}
                            </button>
                        </div>
                        {errors.confirmPassword && <span className="error-text">{errors.confirmPassword}</span>}
                    </div>

                    <button className="btn btn-primary btn-full" type="submit" disabled={loading}>
                        {loading ? 'Creating…' : 'Create Account'}
                    </button>
                </form>

                <p className="auth-footer">
                    Already have an account? <Link to={loginLink}>Sign in</Link>
                </p>
            </div>
        </div>
    );
}

export default Signup;
