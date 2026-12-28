import React, { createContext, useState, useContext, useEffect, useCallback, useMemo } from 'react';
import api from '../api';

const AuthContext = createContext();

export const useAuth = () => useContext(AuthContext);

// Helper: only use localStorage token if user explicitly chose "Remember Me"
const getToken = () => {
    const sessionTok = sessionStorage.getItem('token');
    if (sessionTok) return sessionTok;
    if (localStorage.getItem('rememberMe') === 'true') {
        return localStorage.getItem('token');
    }
    localStorage.removeItem('token');
    return null;
};

const clearToken = () => {
    sessionStorage.removeItem('token');
    localStorage.removeItem('token');
    localStorage.removeItem('rememberMe');
};

const saveToken = (token, persist) => {
    // Always clear previous storage first so a stale localStorage token never
    // resurfaces after signing in without "Remember me".
    clearToken();
    if (persist) {
        localStorage.setItem('token', token);
        localStorage.setItem('rememberMe', 'true');
    } else {
        sessionStorage.setItem('token', token);
    }
};

function extractAuthError(err, fallback) {
    if (!err?.response) {
        return 'Unable to reach the server. Please check your connection and try again.';
    }
    const { status, data } = err.response;
    const message =
        data?.message ||
        data?.error ||
        data?.errors?.[0]?.msg ||
        data?.errors?.[0]?.message;

    if (message) return message;
    if (status === 429) return 'Too many attempts. Please wait a moment and try again.';
    return fallback;
}

export const AuthProvider = ({ children }) => {
    const [user, setUser] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);

    // Load user on initial render
    useEffect(() => {
        const loadUser = async () => {
            const token = getToken();

            if (!token) {
                setLoading(false);
                return;
            }

            try {
                const response = await api.get('/auth/me');
                setUser(response.data.user);
            } catch (err) {
                clearToken();
                setUser(null);
            } finally {
                setLoading(false);
            }
        };

        loadUser();
    }, []);

    // Signup function
    const signup = useCallback(async (userData) => {
        setError(null);
        try {
            const response = await api.post('/auth/signup', userData);
            const { token, user: createdUser } = response.data;

            saveToken(token, false); // signup always uses session storage
            setUser(createdUser);

            return { success: true, user: createdUser };
        } catch (err) {
            const message = extractAuthError(err, 'Signup failed');
            setError(message);
            return { success: false, error: message };
        }
    }, []);

    // Login function — rememberMe controls storage type
    const login = useCallback(async (email, password, rememberMe = false) => {
        setError(null);
        try {
            const response = await api.post('/auth/login', {
                email: typeof email === 'string' ? email.trim() : email,
                password,
            });
            const { token, user: loggedInUser } = response.data;

            saveToken(token, rememberMe);
            setUser(loggedInUser);

            return { success: true, user: loggedInUser };
        } catch (err) {
            const message = extractAuthError(err, 'Login failed');
            setError(message);
            return { success: false, error: message };
        }
    }, []);

    // Dedicated Platform Admin Login — calls /auth/admin/login (separate from normal user login)
    const adminLogin = useCallback(async (email, password, rememberMe = false) => {
        setError(null);
        try {
            const response = await api.post('/auth/admin/login', {
                email: typeof email === 'string' ? email.trim() : email,
                password,
            });
            const { token, user: loggedInUser } = response.data;

            saveToken(token, rememberMe);
            setUser(loggedInUser);

            return { success: true, user: loggedInUser };
        } catch (err) {
            const message = extractAuthError(err, 'Administrator sign-in failed');
            setError(message);
            return { success: false, error: message, code: err?.response?.data?.code || null };
        }
    }, []);

    // Request password reset link
    const forgotPassword = useCallback(async (email) => {
        setError(null);
        try {
            const response = await api.post('/auth/forgot-password', {
                email: typeof email === 'string' ? email.trim() : email,
            });
            return {
                success: true,
                message: response.data.message,
                devResetUrl: response.data.dev_reset_url || null,
            };
        } catch (err) {
            const message = extractAuthError(err, 'Unable to send password reset instructions');
            setError(message);
            return { success: false, error: message };
        }
    }, []);

    // Validate password reset token before showing the reset form
    const validateResetToken = useCallback(async (token) => {
        try {
            const response = await api.post('/auth/reset-password/validate', { token });
            return { valid: Boolean(response.data.valid) };
        } catch (err) {
            const message = extractAuthError(err, 'This password reset link is invalid or has expired.');
            return {
                valid: false,
                reason: err?.response?.data?.reason || 'invalid',
                error: message,
            };
        }
    }, []);

    // Complete password reset and clear any existing local session
    const resetPassword = useCallback(async (token, password) => {
        setError(null);
        try {
            const response = await api.post('/auth/reset-password', { token, password });
            clearToken();
            setUser(null);
            return { success: true, message: response.data.message };
        } catch (err) {
            const message = extractAuthError(err, 'Unable to reset password');
            setError(message);
            return {
                success: false,
                reason: err?.response?.data?.reason || null,
                error: message,
            };
        }
    }, []);

    // Logout function
    const logout = useCallback(async () => {
        clearToken();
        setUser(null);

        try {
            await api.post('/auth/logout');
        } catch (err) {
            // Client-side logout already cleared local credentials.
        }
    }, []);

    const refreshMe = useCallback(async () => {
        try {
            const response = await api.get('/auth/me');
            setUser(response.data.user);
            return { success: true, user: response.data.user };
        } catch (err) {
            return { success: false };
        }
    }, []);

    const updateProfile = useCallback(async (profile) => {
        setError(null);
        try {
            const response = await api.put('/auth/me', profile);
            setUser(response.data.user);
            return { success: true, user: response.data.user };
        } catch (err) {
            const message = extractAuthError(err, 'Update failed');
            setError(message);
            return { success: false, error: message };
        }
    }, []);

    const value = useMemo(
        () => ({
            user,
            loading,
            error,
            signup,
            login,
            adminLogin,
            forgotPassword,
            validateResetToken,
            resetPassword,
            logout,
            refreshMe,
            updateProfile,
        }),
        [user, loading, error, signup, login, adminLogin, forgotPassword, validateResetToken, resetPassword, logout, refreshMe, updateProfile]
    );

    return (
        <AuthContext.Provider value={value}>
            {children}
        </AuthContext.Provider>
    );
};
