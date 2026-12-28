import React, { useState, useEffect, useRef } from 'react';
import { Link, NavLink, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import {
    FaSignOutAlt, FaUser, FaHeart, FaList, FaChevronDown, FaThLarge,
    FaComments, FaStore, FaCamera, FaShieldAlt, FaCar, FaBell, FaCalculator,
} from 'react-icons/fa';
import { BrandWordmark } from './brand/BrandMark';

const LINKS = [
    { to: '/cars', label: 'Browse 3D Cars', route: true },
    { to: '/verify-chassis', label: 'Verify Chassis', route: true },
    { to: '/valuation', label: 'Car Valuation', route: true },
    { to: '/#dealers', label: 'For Dealers' },
];

function Navbar() {
    const { user, loading, logout } = useAuth();
    const navigate = useNavigate();
    const location = useLocation();
    const [scrolled, setScrolled] = useState(false);
    const [mobileOpen, setMobileOpen] = useState(false);
    const [dropdownOpen, setDropdownOpen] = useState(false);
    const dropdownRef = useRef(null);

    useEffect(() => {
        const onScroll = () => setScrolled(window.scrollY > 8);
        window.addEventListener('scroll', onScroll);
        return () => window.removeEventListener('scroll', onScroll);
    }, []);

    useEffect(() => {
        setMobileOpen(false);
        setDropdownOpen(false);
    }, [location.pathname, location.hash]);

    useEffect(() => {
        const handleClickOutside = (e) => {
            if (dropdownRef.current && !dropdownRef.current.contains(e.target)) setDropdownOpen(false);
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    const handleLogout = async () => {
        setDropdownOpen(false);
        await logout();
        navigate('/');
    };

    const accountLinks = user?.user_type === 'dealer'
        ? [
            ['/dealer/dashboard', 'Dealer dashboard', FaThLarge],
            ['/capture', '3D Capture Studio', FaCamera],
            ['/my-listings', '3D Listings', FaCar],
            ['/dealer/messages', 'Messages & Deals', FaComments],
            ['/dealer/profile', 'Dealership', FaStore],
        ]
        : user?.user_type === 'admin'
            ? [
                ['/admin/dashboard', 'Admin console', FaShieldAlt],
                ['/admin/dealers', 'Dealerships', FaStore],
                ['/admin/moderation', 'Disputes & reports', FaList],
                ['/admin/audit', 'Audit log', FaThLarge],
            ]
            : [
                ['/cars', '3D Marketplace', FaCar],
                ['/capture', '3D Capture Studio', FaCamera],
                ['/my-listings', 'My 3D Listings', FaList],
                ['/buyer/saved-cars', 'Saved 3D Cars', FaHeart],
                ['/buyer/alerts', 'Saved Alerts', FaBell],
                ['/buyer/messages', 'Messages & Deals', FaComments],
                ['/valuation', 'Car Valuation', FaCalculator],
                ['/buyer/profile', 'Profile & Security', FaUser],
            ];

    const renderLink = ({ to, label, route }) => (route
        ? <NavLink key={to} to={to} className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}>{label}</NavLink>
        : <Link key={to} to={to} className="nav-link">{label}</Link>);

    return (
        <nav className={`navbar${scrolled ? ' scrolled' : ''}`} aria-label="Main">
            <div className="nav-container">
                <Link to="/" className="nav-logo" aria-label="AutoLens home">
                    <BrandWordmark />
                </Link>

                <div className="nav-menu">{LINKS.map(renderLink)}</div>

                <div className="nav-auth">
                    {loading ? null : user ? (
                        <div className="nav-user" ref={dropdownRef}>
                            <button
                                type="button"
                                onClick={() => setDropdownOpen(!dropdownOpen)}
                                aria-haspopup="menu"
                                aria-expanded={dropdownOpen}
                                style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', background: 'none', border: 'none', padding: 0 }}
                            >
                                <span className="user-avatar-sm">{user.name?.[0]?.toUpperCase() || '?'}</span>
                                <span className="user-name">{user.name?.split(' ')[0] || 'Account'}</span>
                                <FaChevronDown aria-hidden="true" style={{ fontSize: '0.65rem', opacity: 0.6, transform: dropdownOpen ? 'rotate(180deg)' : 'none' }} />
                            </button>
                            <div className={`user-dropdown${dropdownOpen ? ' show' : ''}`} role="menu">
                                {accountLinks.map(([to, label, Icon]) => (
                                    <Link key={to} to={to} className="dropdown-item" role="menuitem"><Icon /> {label}</Link>
                                ))}
                                <hr className="dropdown-divider" />
                                <button type="button" onClick={handleLogout} className="dropdown-item logout-btn" role="menuitem">
                                    <FaSignOutAlt /> Logout
                                </button>
                            </div>
                        </div>
                    ) : (
                        <>
                            <Link to="/login" className="btn-outline-nav">Login</Link>
                            <Link to="/signup" className="btn-primary-nav">Sign Up</Link>
                        </>
                    )}
                </div>

                <button
                    type="button"
                    className={`hamburger${mobileOpen ? ' open' : ''}`}
                    onClick={() => setMobileOpen(!mobileOpen)}
                    aria-label="Toggle menu"
                    aria-expanded={mobileOpen}
                >
                    <span /><span /><span />
                </button>
            </div>

            <div className={`mobile-menu${mobileOpen ? ' open' : ''}`}>
                {LINKS.map(({ to, label }) => <Link key={to} to={to} className="nav-link">{label}</Link>)}
                {!loading && user ? (
                    <>
                        {accountLinks.map(([to, label]) => <Link key={to} to={to} className="nav-link">{label}</Link>)}
                        <button type="button" onClick={handleLogout} className="nav-link logout-link">Logout</button>
                    </>
                ) : !loading ? (
                    <>
                        <Link to="/login" className="nav-link">Login</Link>
                        <Link to="/signup" className="nav-link">Sign Up</Link>
                    </>
                ) : null}
            </div>
        </nav>
    );
}

export default Navbar;
