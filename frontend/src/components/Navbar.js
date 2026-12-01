import React, { useState, useEffect, useRef } from 'react';
import { Link, NavLink, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { FaSignOutAlt, FaUser, FaHeart, FaList, FaChevronDown, FaThLarge, FaComments, FaTags, FaInbox, FaStore } from 'react-icons/fa';
import { isBuyer } from '../context/SavedCarsContext';
import { BrandWordmark } from './brand/BrandMark';

const LINKS = [
    { to: '/cars', label: 'Browse Cars', route: true },
    { to: '/#how-it-works', label: 'How it works' },
    { to: '/#deal-score', label: 'Deal Score' },
    { to: '/#dealers', label: 'For dealers' },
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

    const accountLinks = isBuyer(user)
        ? [['/buyer/dashboard', 'Dashboard', FaThLarge], ['/buyer/saved-cars', 'Saved cars', FaHeart],
           ['/buyer/enquiries', 'Enquiries & quotes', FaComments], ['/buyer/profile', 'Profile', FaUser]]
        : user?.user_type === 'dealer'
            ? [['/dealer/dashboard', 'Dealer dashboard', FaThLarge], ['/dealer/offers', 'Offers', FaTags],
               ['/dealer/leads', 'Leads', FaInbox], ['/dealer/profile', 'Dealership', FaStore]]
            : [['/profile', 'Profile', FaUser], ['/favorites', 'Saved listings', FaHeart], ['/my-listings', 'My listings', FaList]];

    const renderLink = ({ to, label, route }) => (route
        ? <NavLink key={to} to={to} className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}>{label}</NavLink>
        : <Link key={to} to={to} className="nav-link">{label}</Link>);

    return (
        <nav className={`navbar${scrolled ? ' scrolled' : ''}`} aria-label="Main">
            <div className="nav-container">
                <Link to="/" className="nav-logo" aria-label="DriveDeal home">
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
