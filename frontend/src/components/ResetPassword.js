import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { FaLock, FaEye, FaEyeSlash } from 'react-icons/fa';
import { useAuth } from '../context/AuthContext';
import {
    getPasswordStrength,
    PASSWORD_STRENGTH_COLORS,
    PASSWORD_STRENGTH_LABELS,
} from '../lib/authRedirect';

const TERMINAL_REASONS = new Set(['invalid', 'expired', 'used', 'inactive']);

function ResetPassword() {
    const [searchParams] = useSearchParams();
    const navigate = useNavigate();
    const { validateResetToken, resetPassword } = useAuth();

    const token = (searchParams.get('token') || '').trim();

    const [tokenState, setTokenState] = useState(token ? 'checking' : 'invalid');
    const [tokenError, setTokenError] = useState(
        token ? '' : 'This password reset link is missing a valid reset token.'
    );
    const [password, setPassword] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const [showPwd, setShowPwd] = useState(false);
    const [showConfirmPwd, setShowConfirmPwd] = useState(false);
    const [errors, setErrors] = useState({});
    const [submitting, setSubmitting] = useState(false);

    useEffect(() => {
        if (!token) {
            setTokenState('invalid');
            setTokenError('This password reset link is missing a valid reset token.');
            return undefined;
        }

        let alive = true;
        setTokenState('checking');
        validateResetToken(token).then((result) => {
            if (!alive) return;
            if (result.valid) {
                setTokenState('ready');
                setTokenError('');
            } else {
                setTokenState('invalid');
                setTokenError(result.error || 'This password reset link is invalid or has expired.');
            }
        });
        return () => { alive = false; };
    }, [token, validateResetToken]);

    const validateForm = () => {
        const errs = {};
        if (!password) errs.password = 'New password is required';
        else if (password.length < 6) errs.password = 'Password must be at least 6 characters';
        else if (password.length > 128) errs.password = 'Password must be 128 characters or fewer';
        else if (!/(?=.*[A-Za-z])(?=.*\d)/.test(password)) {
            errs.password = 'Must include at least one letter and one number';
        }

        if (!confirmPassword) errs.confirmPassword = 'Please confirm your new password';
        else if (password !== confirmPassword) errs.confirmPassword = 'Passwords do not match';
        return errs;
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (submitting) return;

        const errs = validateForm();
        if (Object.keys(errs).length) {
            setErrors(errs);
            return;
        }

        setSubmitting(true);
        setErrors({});
        const result = await resetPassword(token, password);
        setSubmitting(false);

        if (result.success) {
            navigate('/login', {
                replace: true,
                state: {
                    passwordReset: true,
                    message: result.message || 'Password updated. Sign in with your new password.',
                },
            });
        } else if (TERMINAL_REASONS.has(result.reason)) {
            setTokenState('invalid');
            setTokenError(result.error || 'This password reset link is no longer valid.');
        } else {
            setErrors({ general: result.error });
        }
    };

    const strength = getPasswordStrength(password);

    return (
        <div className="auth-container">
            <div className="auth-card">
                <h2>Reset Password</h2>

                {tokenState === 'checking' && (
                    <>
                        <p className="auth-subtitle">Verifying your password reset link…</p>
                        <div className="loading-center" style={{ padding: '1.5rem 0' }}>
                            <div className="spinner" role="status" aria-label="Verifying reset link" />
                        </div>
                    </>
                )}

                {tokenState === 'invalid' && (
                    <>
                        <p className="auth-subtitle">This link cannot be used to reset your password.</p>
                        <div className="alert alert-error" role="alert">{tokenError}</div>
                        <div className="auth-form" style={{ marginTop: '1rem' }}>
                            <Link to="/forgot-password" className="btn btn-primary btn-full">
                                Request a new reset link
                            </Link>
                        </div>
                    </>
                )}

                {tokenState === 'ready' && (
                    <>
                        <p className="auth-subtitle">
                            Choose a new password. Existing signed-in sessions will be signed out for security.
                        </p>

                        {errors.general && (
                            <div className="alert alert-error" role="alert">{errors.general}</div>
                        )}

                        <form className="auth-form" onSubmit={handleSubmit} noValidate>
                            <div className="form-group">
                                <label className="form-label" htmlFor="reset-password">
                                    <FaLock style={{ marginRight: '0.3rem' }} aria-hidden="true" />New Password
                                </label>
                                <div className="input-wrapper">
                                    <input
                                        id="reset-password"
                                        className={`form-input with-icon-left with-icon-right${errors.password ? ' error' : ''}`}
                                        type={showPwd ? 'text' : 'password'}
                                        name="password"
                                        autoComplete="new-password"
                                        value={password}
                                        onChange={(e) => {
                                            setPassword(e.target.value);
                                            if (errors.password || errors.general) {
                                                setErrors((prev) => ({ ...prev, password: '', general: '' }));
                                            }
                                        }}
                                        placeholder="Create a new password"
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
                                {password && (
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
                                <label className="form-label" htmlFor="reset-confirm-password">
                                    <FaLock style={{ marginRight: '0.3rem' }} aria-hidden="true" />Confirm New Password
                                </label>
                                <div className="input-wrapper">
                                    <input
                                        id="reset-confirm-password"
                                        className={`form-input with-icon-left with-icon-right${errors.confirmPassword ? ' error' : ''}`}
                                        type={showConfirmPwd ? 'text' : 'password'}
                                        name="confirmPassword"
                                        autoComplete="new-password"
                                        value={confirmPassword}
                                        onChange={(e) => {
                                            setConfirmPassword(e.target.value);
                                            if (errors.confirmPassword || errors.general) {
                                                setErrors((prev) => ({ ...prev, confirmPassword: '', general: '' }));
                                            }
                                        }}
                                        placeholder="Repeat new password"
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

                            <button className="btn btn-primary btn-full" type="submit" disabled={submitting}>
                                {submitting ? 'Updating password…' : 'Update Password'}
                            </button>
                        </form>
                    </>
                )}

                <p className="auth-footer">
                    <Link to="/login">Back to Sign In</Link>
                </p>
            </div>
        </div>
    );
}

export default ResetPassword;
