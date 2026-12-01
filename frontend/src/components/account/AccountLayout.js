import React from 'react';
import { NavLink } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';

/** Shared shell for signed-in areas: side navigation (a tab strip on small screens) + page header. */
function AccountLayout({ links, roleLabel, displayName, title, subtitle, actions, banner, children }) {
    const { user } = useAuth();
    const name = displayName || user?.name;
    return (
        <div className="account-page">
            <aside className="account-nav" aria-label={roleLabel}>
                <div className="account-user">
                    <span className="user-avatar-sm">{name?.[0]?.toUpperCase() || '?'}</span>
                    <div>
                        <strong>{name}</strong>
                        <span>{roleLabel}</span>
                    </div>
                </div>
                <nav>
                    {links.map(([to, label, Icon]) => (
                        <NavLink key={to} to={to} className={({ isActive }) => `account-link${isActive ? ' active' : ''}`}>
                            <Icon aria-hidden="true" /> {label}
                        </NavLink>
                    ))}
                </nav>
            </aside>
            <main className="account-main">
                {banner}
                <header className="account-head">
                    <div>
                        <h1 className="page-title">{title}</h1>
                        {subtitle && <p className="section-subtitle" style={{ marginTop: '0.25rem' }}>{subtitle}</p>}
                    </div>
                    {actions}
                </header>
                {children}
            </main>
        </div>
    );
}

export default AccountLayout;
