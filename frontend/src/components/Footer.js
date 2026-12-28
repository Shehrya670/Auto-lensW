import React from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { BrandWordmark } from './brand/BrandMark';

function Footer() {
    const auth = useAuth();
    const user = auth?.user || null;
    const profileLink = user?.user_type === 'dealer'
        ? '/dealer/profile'
        : user?.user_type === 'admin'
            ? '/admin/dashboard'
            : '/buyer/profile';

    return (
        <footer className="footer">
            <div className="footer-content">
                <div className="footer-brand">
                    <Link to="/" className="nav-logo" aria-label="AutoLens home"><BrandWordmark size={26} /></Link>
                    <p>Pakistan’s AI-powered 3D verified used &amp; JDM car marketplace and dealership showroom platform.</p>
                </div>

                <div className="footer-col">
                    <h4>Marketplace</h4>
                    <ul>
                        <li><Link to="/cars">Browse 3D cars</Link></li>
                        <li><Link to="/verify-chassis">Verify JDM chassis</Link></li>
                        <li><Link to="/valuation">Car valuation</Link></li>
                        <li><Link to="/#how-it-works">How it works</Link></li>
                    </ul>
                </div>

                <div className="footer-col">
                    <h4>For dealers</h4>
                    <ul>
                        <li><Link to="/#dealers">Partner with us</Link></li>
                        <li><Link to="/signup?role=dealer">Register a dealership</Link></li>
                        <li><Link to="/login">Dealer sign in</Link></li>
                    </ul>
                </div>

                <div className="footer-col">
                    <h4>Account</h4>
                    <ul>
                        {user ? (
                            <>
                                <li><Link to={profileLink}>{user.user_type === 'admin' ? 'Admin console' : 'Your profile'}</Link></li>
                                {user.user_type !== 'admin' && <li><Link to="/capture">3D Capture Studio</Link></li>}
                                <li><Link to="/cars">3D Marketplace</Link></li>
                            </>
                        ) : (
                            <>
                                <li><Link to="/login">Sign in</Link></li>
                                <li><Link to="/signup">Create account</Link></li>
                                <li><Link to="/verify-chassis">Verify chassis</Link></li>
                            </>
                        )}
                    </ul>
                </div>
            </div>
            <div className="footer-bottom">
                <span>© {new Date().getFullYear()} AutoLens v2.0. All rights reserved.</span>
                <span>Listings and dealers marked DEMO contain illustrative data. Phase 2 partner modules are marked STUB.</span>
            </div>
        </footer>
    );
}

export default Footer;
