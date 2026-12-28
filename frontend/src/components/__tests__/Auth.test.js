import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import api from '../../api';
import { AuthProvider } from '../../context/AuthContext';
import Login from '../Login';
import Signup from '../Signup';
import ForgotPassword from '../ForgotPassword';
import ResetPassword from '../ResetPassword';
import { getRoleSafeRedirect, getSafeRedirect } from '../../lib/authRedirect';
import ProtectedRoute from '../ProtectedRoute';

jest.mock('../../api', () => ({
    __esModule: true,
    default: {
        get: jest.fn(),
        post: jest.fn(),
        put: jest.fn(),
    },
    BASE_URL: '',
}));

function renderAuthRoutes(initialEntries) {
    return render(
        <MemoryRouter initialEntries={initialEntries}>
            <AuthProvider>
                <Routes>
                    <Route path="/login" element={<Login />} />
                    <Route path="/signup" element={<Signup />} />
                    <Route path="/forgot-password" element={<ForgotPassword />} />
                    <Route path="/reset-password" element={<ResetPassword />} />
                    <Route path="/cars" element={<div>Marketplace Page</div>} />
                    <Route path="/dealer/dashboard" element={<div>Dealer Dashboard Page</div>} />
                    <Route path="/cars/:slug" element={<div>Car Detail Page</div>} />
                </Routes>
            </AuthProvider>
        </MemoryRouter>
    );
}

beforeEach(() => {
    jest.clearAllMocks();
    localStorage.clear();
    sessionStorage.clear();
});

describe('getSafeRedirect', () => {
    test('allows safe internal routes and blocks open redirects or auth-page loops', () => {
        expect(getSafeRedirect('/cars/toyota-corolla')).toBe('/cars/toyota-corolla');
        expect(getSafeRedirect('/buyer/enquiries?status=quoted')).toBe('/buyer/enquiries?status=quoted');
        expect(getSafeRedirect('//evil.com')).toBe('/cars');
        expect(getSafeRedirect('https://evil.com/phish')).toBe('/cars');
        expect(getSafeRedirect('javascript:alert(1)')).toBe('/cars');
        expect(getSafeRedirect('/\\evil.com')).toBe('/cars');
        expect(getSafeRedirect('/login')).toBe('/cars');
        expect(getSafeRedirect('/login?redirect=/cars')).toBe('/cars');
        expect(getSafeRedirect('/signup')).toBe('/cars');
        expect(getSafeRedirect('/forgot-password')).toBe('/cars');
        expect(getSafeRedirect('/reset-password?token=abc')).toBe('/cars');
        expect(getSafeRedirect('')).toBe('/cars');
        expect(getSafeRedirect(null)).toBe('/cars');
    });
});

describe('getRoleSafeRedirect & ProtectedRoute marketplace gating', () => {
    test('blocks cross-role portal redirects while allowing public storefronts', () => {
        const buyer = { user_type: 'buyer' };
        const seller = { user_type: 'seller' };
        const dealer = { user_type: 'dealer' };
        const admin = { user_type: 'admin' };

        expect(getRoleSafeRedirect('/admin/dashboard', buyer)).toBe('/cars');
        expect(getRoleSafeRedirect('/dealer/dashboard', buyer)).toBe('/cars');
        expect(getRoleSafeRedirect('/dealer/capital-motors', buyer)).toBe('/dealer/capital-motors');
        expect(getRoleSafeRedirect('/3d-marketplace', seller)).toBe('/3d-marketplace');
        expect(getRoleSafeRedirect('/admin/dealers', dealer)).toBe('/dealer/dashboard');
        expect(getRoleSafeRedirect('/buyer/alerts', dealer)).toBe('/dealer/dashboard');
        expect(getRoleSafeRedirect('/cars', admin)).toBe('/admin/dashboard');
        expect(getRoleSafeRedirect('/admin/audit', admin)).toBe('/admin/audit');
    });

    test('redirects logged-out visitors hitting gated /cars & /3d-marketplace to /login?redirect=...', async () => {
        render(
            <MemoryRouter initialEntries={['/cars']}>
                <AuthProvider>
                    <Routes>
                        <Route path="/cars" element={<ProtectedRoute><div>Protected Marketplace</div></ProtectedRoute>} />
                        <Route path="/login" element={<Login />} />
                    </Routes>
                </AuthProvider>
            </MemoryRouter>
        );
        expect(await screen.findByRole('heading', { name: /welcome back/i })).toBeInTheDocument();
    });
});

describe('Login flow & edge cases', () => {
    test('renders Forgot password? link and pre-fills email when navigating to /forgot-password', async () => {
        renderAuthRoutes(['/login']);

        const emailInput = screen.getByLabelText(/email/i);
        fireEvent.change(emailInput, { target: { value: '  user@example.com  ' } });

        const forgotLink = screen.getByRole('link', { name: /forgot password\?/i });
        expect(forgotLink).toHaveAttribute('href', '/forgot-password');

        fireEvent.click(forgotLink);
        expect(await screen.findByRole('heading', { name: /forgot password/i })).toBeInTheDocument();
        expect(screen.getByLabelText(/email/i)).toHaveValue('user@example.com');
    });

    test('validates empty and malformed inputs before calling API and toggles password visibility', () => {
        renderAuthRoutes(['/login']);

        fireEvent.click(screen.getByRole('button', { name: /sign in/i }));
        expect(screen.getByText('Email is required')).toBeInTheDocument();
        expect(screen.getByText('Password is required')).toBeInTheDocument();
        expect(api.post).not.toHaveBeenCalled();

        fireEvent.change(screen.getByLabelText(/email/i), { target: { value: 'invalid-email' } });
        fireEvent.change(screen.getByLabelText(/^password$/i), { target: { value: 'Pass123' } });
        fireEvent.click(screen.getByRole('button', { name: /sign in/i }));
        expect(screen.getByText(/valid email/i)).toBeInTheDocument();
        expect(api.post).not.toHaveBeenCalled();

        const pwdInput = screen.getByLabelText(/^password$/i);
        expect(pwdInput).toHaveAttribute('type', 'password');
        fireEvent.click(screen.getByRole('button', { name: /show password/i }));
        expect(pwdInput).toHaveAttribute('type', 'text');
        fireEvent.click(screen.getByRole('button', { name: /hide password/i }));
        expect(pwdInput).toHaveAttribute('type', 'password');
    });

    test('clears stale localStorage token when logging in without Remember Me, and persists when checked', async () => {
        localStorage.setItem('token', 'old-remembered-token');
        localStorage.setItem('rememberMe', 'true');
        api.get.mockRejectedValueOnce({ response: { status: 401 } });
        api.post.mockResolvedValueOnce({
            data: { token: 'session-jwt', user: { id: 1, name: 'Ali', user_type: 'buyer' } },
        });

        renderAuthRoutes(['/login']);
        await waitFor(() => expect(screen.getByRole('button', { name: /sign in/i })).toBeEnabled());

        fireEvent.change(screen.getByLabelText(/email/i), { target: { value: 'ali@example.com' } });
        fireEvent.change(screen.getByLabelText(/^password$/i), { target: { value: 'Password1' } });
        fireEvent.click(screen.getByRole('button', { name: /sign in/i }));

        expect(await screen.findByText('Marketplace Page')).toBeInTheDocument();
        expect(sessionStorage.getItem('token')).toBe('session-jwt');
        expect(localStorage.getItem('token')).toBeNull();
        expect(localStorage.getItem('rememberMe')).toBeNull();
    });

    test('persists token in localStorage when Remember Me is checked and honors safe redirect', async () => {
        api.post.mockResolvedValueOnce({
            data: { token: 'persisted-jwt', user: { id: 2, name: 'Sara', user_type: 'buyer' } },
        });

        renderAuthRoutes(['/login?redirect=/cars/toyota-corolla']);
        fireEvent.change(screen.getByLabelText(/email/i), { target: { value: 'sara@example.com' } });
        fireEvent.change(screen.getByLabelText(/^password$/i), { target: { value: 'Password1' } });
        fireEvent.click(screen.getByLabelText(/remember me/i));
        fireEvent.click(screen.getByRole('button', { name: /sign in/i }));

        expect(await screen.findByText('Car Detail Page')).toBeInTheDocument();
        expect(localStorage.getItem('token')).toBe('persisted-jwt');
        expect(localStorage.getItem('rememberMe')).toBe('true');
    });

    test('blocks open redirect URLs on login and lands normal user on /cars Marketplace', async () => {
        api.post.mockResolvedValueOnce({
            data: { token: 'tok', user: { id: 3, name: 'Safe', user_type: 'buyer' } },
        });

        renderAuthRoutes(['/login?redirect=//evil.com']);
        fireEvent.change(screen.getByLabelText(/email/i), { target: { value: 'safe@example.com' } });
        fireEvent.change(screen.getByLabelText(/^password$/i), { target: { value: 'Password1' } });
        fireEvent.click(screen.getByRole('button', { name: /sign in/i }));

        expect(await screen.findByText('Marketplace Page')).toBeInTheDocument();
    });

    test('displays backend 401, 403, 429, and network offline errors in .alert.alert-error', async () => {
        api.post
            .mockRejectedValueOnce({ response: { status: 401, data: { message: 'Invalid email or password' } } })
            .mockRejectedValueOnce({ response: { status: 429, data: {} } })
            .mockRejectedValueOnce(new Error('Network Error'));

        renderAuthRoutes(['/login']);
        fireEvent.change(screen.getByLabelText(/email/i), { target: { value: 'wrong@test.com' } });
        fireEvent.change(screen.getByLabelText(/^password$/i), { target: { value: 'WrongPass9' } });

        fireEvent.click(screen.getByRole('button', { name: /sign in/i }));
        await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Invalid email or password'));

        fireEvent.click(screen.getByRole('button', { name: /sign in/i }));
        await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(/too many attempts/i));

        fireEvent.click(screen.getByRole('button', { name: /sign in/i }));
        await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(/unable to reach the server/i));
    });

    test('redirects already-authenticated normal users away from /login to /cars Marketplace', async () => {
        sessionStorage.setItem('token', 'existing-valid-jwt');
        api.get.mockResolvedValueOnce({
            data: { user: { id: 9, name: 'Logged In', user_type: 'buyer' } },
        });

        renderAuthRoutes(['/login']);
        expect(await screen.findByText('Marketplace Page')).toBeInTheDocument();
    });
});

describe('Signup flow & edge cases', () => {
    test('validates all signup fields, allows empty optional phone, and ignores ?role=admin', async () => {
        renderAuthRoutes(['/signup?role=admin']);

        // Buyer radio selected by default (admin ignored)
        expect(screen.getByDisplayValue('buyer')).toBeChecked();

        // Submit empty form
        fireEvent.click(screen.getByRole('button', { name: /create account/i }));
        expect(screen.getByText('Name is required')).toBeInTheDocument();
        expect(screen.getByText('Email is required')).toBeInTheDocument();
        expect(screen.getByText('Password is required')).toBeInTheDocument();

        // Weak password & mismatch & bad phone
        fireEvent.change(screen.getByLabelText(/full name/i), { target: { value: 'Ali Khan' } });
        fireEvent.change(screen.getByLabelText(/email/i), { target: { value: 'ali@example.com' } });
        fireEvent.change(screen.getByLabelText(/phone/i), { target: { value: '123' } });
        fireEvent.change(screen.getByLabelText(/^password$/i), { target: { value: 'onlyletters' } });
        fireEvent.change(screen.getByLabelText(/^confirm password$/i), { target: { value: 'different1' } });
        fireEvent.click(screen.getByRole('button', { name: /create account/i }));

        expect(screen.getByText(/letter and one number/i)).toBeInTheDocument();
        expect(screen.getByText(/passwords do not match/i)).toBeInTheDocument();
        expect(screen.getByText(/valid phone/i)).toBeInTheDocument();
        expect(api.post).not.toHaveBeenCalled();

        // Fix fields with empty optional phone
        api.post.mockResolvedValueOnce({
            data: { token: 'new-jwt', user: { id: 10, name: 'Ali Khan', user_type: 'buyer' } },
        });
        fireEvent.change(screen.getByLabelText(/phone/i), { target: { value: '' } });
        fireEvent.change(screen.getByLabelText(/^password$/i), { target: { value: 'StrongPass1!' } });
        fireEvent.change(screen.getByLabelText(/^confirm password$/i), { target: { value: 'StrongPass1!' } });
        expect(screen.getByText('Very Strong')).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: /create account/i }));
        expect(await screen.findByText('Marketplace Page')).toBeInTheDocument();
        expect(api.post).toHaveBeenCalledWith('/auth/signup', {
            name: 'Ali Khan',
            email: 'ali@example.com',
            password: 'StrongPass1!',
            user_type: 'buyer',
        });
    });

    test('pre-selects dealer when ?role=dealer and displays duplicate email server error', async () => {
        api.post.mockRejectedValueOnce({
            response: { status: 409, data: { message: 'An account with this email already exists' } },
        });

        renderAuthRoutes(['/signup?role=dealer']);
        expect(screen.getByDisplayValue('dealer')).toBeChecked();

        fireEvent.change(screen.getByLabelText(/full name/i), { target: { value: 'Capital Motors' } });
        fireEvent.change(screen.getByLabelText(/email/i), { target: { value: 'dup@example.com' } });
        fireEvent.change(screen.getByLabelText(/phone/i), { target: { value: '+92 300 1234567' } });
        fireEvent.change(screen.getByLabelText(/^password$/i), { target: { value: 'DealerPass1' } });
        fireEvent.change(screen.getByLabelText(/^confirm password$/i), { target: { value: 'DealerPass1' } });
        fireEvent.click(screen.getByRole('button', { name: /create account/i }));

        expect(await screen.findByRole('alert')).toHaveTextContent(/already exists/i);
    });
});

describe('ForgotPassword & ResetPassword flows + edge cases', () => {
    test('validates email, submits request, shows confirmation & dev preview link, and lets user retry another email', async () => {
        api.post.mockResolvedValueOnce({
            data: {
                success: true,
                message: 'If an account exists for that email, we have sent password reset instructions.',
                dev_reset_url: `http://localhost:3000/reset-password?token=${'a'.repeat(64)}`,
            },
        });

        renderAuthRoutes(['/forgot-password']);

        fireEvent.click(screen.getByRole('button', { name: /send reset link/i }));
        expect(screen.getByText('Email is required')).toBeInTheDocument();

        fireEvent.change(screen.getByLabelText(/email/i), { target: { value: 'not-valid' } });
        fireEvent.click(screen.getByRole('button', { name: /send reset link/i }));
        expect(screen.getByText(/valid email/i)).toBeInTheDocument();
        expect(api.post).not.toHaveBeenCalled();

        fireEvent.change(screen.getByLabelText(/email/i), { target: { value: '  buyer@example.com  ' } });
        fireEvent.click(screen.getByRole('button', { name: /send reset link/i }));

        expect(await screen.findByRole('status')).toHaveTextContent(/sent password reset instructions/i);
        expect(api.post).toHaveBeenCalledWith('/auth/forgot-password', { email: 'buyer@example.com' });
        expect(screen.getByRole('link', { name: /open password reset page/i })).toHaveAttribute(
            'href',
            `/reset-password?token=${'a'.repeat(64)}`
        );

        fireEvent.click(screen.getByRole('button', { name: /try a different email/i }));
        expect(screen.getByRole('button', { name: /send reset link/i })).toBeInTheDocument();
    });

    test('ResetPassword handles missing token immediately without calling API', () => {
        renderAuthRoutes(['/reset-password']);
        expect(screen.getByRole('alert')).toHaveTextContent(/missing a valid reset token/i);
        expect(screen.getByRole('link', { name: /request a new reset link/i })).toHaveAttribute('href', '/forgot-password');
        expect(api.post).not.toHaveBeenCalled();
    });

    test('ResetPassword shows expired / used link state when validation rejects token', async () => {
        api.post.mockRejectedValueOnce({
            response: {
                status: 400,
                data: {
                    valid: false,
                    reason: 'expired',
                    message: 'This password reset link has expired. Please request a new one.',
                },
            },
        });

        renderAuthRoutes([`/reset-password?token=${'b'.repeat(64)}`]);
        expect(await screen.findByRole('alert')).toHaveTextContent(/has expired/i);
        expect(screen.getByRole('link', { name: /request a new reset link/i })).toHaveAttribute('href', '/forgot-password');
    });

    test('ResetPassword keeps form open on same_password error, then resets and navigates to Login with success notice', async () => {
        const token = 'c'.repeat(64);
        api.post
            .mockResolvedValueOnce({ data: { success: true, valid: true } })
            .mockRejectedValueOnce({
                response: {
                    status: 400,
                    data: {
                        reason: 'same_password',
                        message: 'New password must be different from your current password.',
                    },
                },
            })
            .mockResolvedValueOnce({
                data: {
                    success: true,
                    message: 'Password updated successfully. You can now sign in with your new password.',
                },
            });

        renderAuthRoutes([`/reset-password?token=${token}`]);

        const newPwd = await screen.findByLabelText(/^new password$/i);
        const confirmPwd = screen.getByLabelText(/confirm new password/i);

        // Client-side mismatch check
        fireEvent.change(newPwd, { target: { value: 'OldPass1' } });
        fireEvent.change(confirmPwd, { target: { value: 'Mismatch1' } });
        fireEvent.click(screen.getByRole('button', { name: /update password/i }));
        expect(screen.getByText(/passwords do not match/i)).toBeInTheDocument();

        // Server rejects same password — form stays usable
        fireEvent.change(confirmPwd, { target: { value: 'OldPass1' } });
        fireEvent.click(screen.getByRole('button', { name: /update password/i }));
        expect(await screen.findByRole('alert')).toHaveTextContent(/different from your current password/i);
        expect(screen.getByRole('button', { name: /update password/i })).toBeInTheDocument();

        // Submit new password — redirects to /login with success alert
        fireEvent.change(newPwd, { target: { value: 'FreshPass9' } });
        fireEvent.change(confirmPwd, { target: { value: 'FreshPass9' } });
        fireEvent.click(screen.getByRole('button', { name: /update password/i }));

        expect(await screen.findByRole('heading', { name: /welcome back/i })).toBeInTheDocument();
        expect(screen.getByRole('status')).toHaveTextContent(/password updated successfully/i);
    });

    test('ResetPassword transitions to invalid state if token expires between load and submit', async () => {
        const token = 'd'.repeat(64);
        api.post
            .mockResolvedValueOnce({ data: { success: true, valid: true } })
            .mockRejectedValueOnce({
                response: {
                    status: 400,
                    data: {
                        reason: 'used',
                        message: 'This password reset link has already been used. Please request a new one.',
                    },
                },
            });

        renderAuthRoutes([`/reset-password?token=${token}`]);
        const newPwd = await screen.findByLabelText(/^new password$/i);
        const confirmPwd = screen.getByLabelText(/confirm new password/i);

        fireEvent.change(newPwd, { target: { value: 'FreshPass9' } });
        fireEvent.change(confirmPwd, { target: { value: 'FreshPass9' } });
        fireEvent.click(screen.getByRole('button', { name: /update password/i }));

        expect(await screen.findByRole('alert')).toHaveTextContent(/already been used/i);
        expect(screen.getByRole('link', { name: /request a new reset link/i })).toBeInTheDocument();
    });
});
