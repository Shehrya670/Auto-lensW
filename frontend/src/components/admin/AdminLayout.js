import React, { useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import {
    FaThLarge, FaStore, FaShieldAlt, FaTags, FaUsers, FaHistory,
    FaSignOutAlt, FaExternalLinkAlt, FaBars, FaTimes,
} from 'react-icons/fa';
import { useAuth } from '../../context/AuthContext';
import { BrandMark } from '../brand/BrandMark';

const LINKS = [
    ['/admin/dashboard', 'Attention Queue', FaThLarge],
    ['/admin/dealers', 'Dealerships', FaStore],
    ['/admin/moderation', 'Disputes & Reports', FaShieldAlt],
    ['/admin/taxonomy', 'Taxonomy & Taxes', FaTags],
    ['/admin/users', 'Users & Roles', FaUsers],
    ['/admin/audit', 'Audit Log', FaHistory],
];

/**
 * Standalone Platform Admin Console Shell — visually and structurally distinct
 * from the buyer/seller/dealer consumer interface (dedicated Deep Forest sidebar,
 * governance topbar, no public marketplace navbar/footer, direct sign-out to /admin/login).
 */
function AdminLayout({ title, subtitle, actions, children }) {
    const { user, logout } = useAuth();
    const navigate = useNavigate();
    const [mobileNavOpen, setMobileNavOpen] = useState(false);

    const handleAdminLogout = async () => {
        await logout();
        navigate('/admin/login', { replace: true });
    };

    return (
        <div className="admin-shell">
            <aside className={`admin-sidebar${mobileNavOpen ? ' open' : ''}`} aria-label="Admin console navigation">
                <div className="admin-sidebar-brand">
                    <Link to="/admin/dashboard" className="admin-brand-link">
                        <BrandMark size={28} />
                        <div>
                            <span className="admin-brand-name">AutoLens</span>
                            <span className="admin-brand-tag">Admin Console</span>
                        </div>
                    </Link>
                    <button
                        type="button"
                        className="admin-mobile-close"
                        aria-label="Close admin menu"
                        onClick={() => setMobileNavOpen(false)}
                    >
                        <FaTimes aria-hidden="true" />
                    </button>
                </div>

                <nav className="admin-nav">
                    {LINKS.map(([to, label, Icon]) => (
                        <NavLink
                            key={to}
                            to={to}
                            className={({ isActive }) => `admin-nav-link${isActive ? ' active' : ''}`}
                            onClick={() => setMobileNavOpen(false)}
                        >
                            <Icon aria-hidden="true" />
                            <span>{label}</span>
                        </NavLink>
                    ))}
                </nav>

                <div className="admin-sidebar-foot">
                    <div className="admin-identity-box">
                        <span className="admin-identity-role">Signed in as Admin</span>
                        <strong>{user?.name || 'Platform Admin'}</strong>
                        <span className="admin-identity-email">{user?.email}</span>
                    </div>

                    <Link to="/" className="admin-foot-link" target="_blank" rel="noopener noreferrer">
                        <FaExternalLinkAlt aria-hidden="true" /> View Public Site
                    </Link>
                    <button type="button" className="admin-signout-btn" onClick={handleAdminLogout}>
                        <FaSignOutAlt aria-hidden="true" /> Admin Sign Out
                    </button>
                </div>
            </aside>

            <div className="admin-main">
                <header className="admin-topbar">
                    <div className="admin-topbar-left">
                        <button
                            type="button"
                            className="admin-mobile-toggle"
                            aria-label="Open admin navigation"
                            onClick={() => setMobileNavOpen(true)}
                        >
                            <FaBars aria-hidden="true" />
                        </button>
                        <div>
                            <span className="admin-topbar-eyebrow">Platform Governance & Moderation</span>
                            <h1>{title}</h1>
                            {subtitle && <p className="admin-topbar-sub">{subtitle}</p>}
                        </div>
                    </div>
                    {actions && <div className="admin-topbar-actions">{actions}</div>}
                </header>

                <div className="admin-content">
                    {children}
                </div>
            </div>
        </div>
    );
}

export default AdminLayout;
