import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { getDefaultHome } from '../lib/authRedirect';

/**
 * Requires a signed-in user; with `roles`, also requires one of those user types.
 * This only shapes navigation — every API route enforces the same rules server-side.
 */
function ProtectedRoute({ children, roles, loginPath }) {
    const { user, loading } = useAuth();
    const location = useLocation();

    if (loading) return (
        <div className="loading-center" style={{ minHeight: '60vh' }}>
            <div className="spinner" role="status" aria-label="Loading" />
        </div>
    );

    const isAdminOnly = roles && roles.length === 1 && roles[0] === 'admin';
    const targetLogin = loginPath || (isAdminOnly ? '/admin/login' : '/login');

    if (!user) {
        return <Navigate to={`${targetLogin}?redirect=${encodeURIComponent(location.pathname + location.search)}`} replace />;
    }

    if (roles && !roles.includes(user.user_type)) {
        return <Navigate to={getDefaultHome(user)} replace />;
    }

    return children;
}

export default ProtectedRoute;
