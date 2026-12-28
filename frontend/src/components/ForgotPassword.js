import React, { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { FaEnvelope } from 'react-icons/fa';
import { useAuth } from '../context/AuthContext';
import { EMAIL_RE } from '../lib/authRedirect';

function toInternalResetPath(url) {
    if (!url) return null;
    try {
        const parsed = new URL(url, window.location.origin);
        return `${parsed.pathname}${parsed.search}`;
    } catch {
        return null;
    }
}

function ForgotPassword() {
    const location = useLocation();
    const { forgotPassword } = useAuth();
    const [email, setEmail] = useState(location.state?.email || '');
    const [fieldError, setFieldError] = useState('');
    const [generalError, setGeneralError] = useState('');
    const [loading, setLoading] = useState(false);
    const [submitted, setSubmitted] = useState(null);

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (loading) return;

        const trimmed = email.trim();
        if (!trimmed) {
            setFieldError('Email is required');
            return;
        }
        if (trimmed.length > 100) {
            setFieldError('Email is too long');
            return;
        }
        if (!EMAIL_RE.test(trimmed)) {
            setFieldError('Please enter a valid email address');
            return;
        }

        setFieldError('');
        setGeneralError('');
        setLoading(true);

        const result = await forgotPassword(trimmed);
        setLoading(false);

        if (result.success) {
            setSubmitted({
                email: trimmed,
                message: result.message || 'If an account exists for that email, we have sent password reset instructions.',
                devResetPath: toInternalResetPath(result.devResetUrl),
            });
        } else {
            setGeneralError(result.error);
        }
    };

    const handleResetView = () => {
        setSubmitted(null);
        setGeneralError('');
        setFieldError('');
    };

    return (
        <div className="auth-container">
            <div className="auth-card">
                <h2>Forgot Password</h2>
                <p className="auth-subtitle">
                    {submitted
                        ? 'Check your inbox for a password reset link'
                        : 'Enter the email address for your AutoLens account and we will send you a reset link.'}
                </p>

                {generalError && (
                    <div className="alert alert-error" role="alert">{generalError}</div>
                )}

                {submitted ? (
                    <div className="auth-form">
                        <div className="alert alert-success" role="status">
                            {submitted.message}
                        </div>

                        <p style={{ fontSize: '0.88rem', color: 'var(--text-2)', lineHeight: 1.5 }}>
                            The link expires in 30 minutes and can only be used once. If you do not see the email for{' '}
                            <strong>{submitted.email}</strong>, check your spam folder.
                        </p>

                        {submitted.devResetPath && (
                            <div className="alert alert-info" role="note">
                                <strong>Local development preview:</strong>{' '}
                                <Link to={submitted.devResetPath} className="forgot-password">
                                    Open password reset page
                                </Link>
                            </div>
                        )}

                        <button
                            type="button"
                            className="btn btn-outline btn-full"
                            onClick={handleResetView}
                        >
                            Try a different email
                        </button>
                    </div>
                ) : (
                    <form className="auth-form" onSubmit={handleSubmit} noValidate>
                        <div className="form-group">
                            <label className="form-label" htmlFor="forgot-email">
                                <FaEnvelope style={{ marginRight: '0.3rem' }} aria-hidden="true" />Email
                            </label>
                            <div className="input-wrapper">
                                <input
                                    id="forgot-email"
                                    className={`form-input with-icon-left${fieldError ? ' error' : ''}`}
                                    type="email"
                                    name="email"
                                    autoComplete="email"
                                    value={email}
                                    onChange={(e) => {
                                        setEmail(e.target.value);
                                        if (fieldError) setFieldError('');
                                        if (generalError) setGeneralError('');
                                    }}
                                    placeholder="you@example.com"
                                />
                                <FaEnvelope className="input-icon-left" aria-hidden="true" />
                            </div>
                            {fieldError && <span className="error-text">{fieldError}</span>}
                        </div>

                        <button className="btn btn-primary btn-full" type="submit" disabled={loading}>
                            {loading ? 'Sending reset link…' : 'Send Reset Link'}
                        </button>
                    </form>
                )}

                <p className="auth-footer">
                    Remembered your password? <Link to="/login">Back to Sign In</Link>
                </p>
            </div>
        </div>
    );
}

export default ForgotPassword;
