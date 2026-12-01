import React from 'react';
import { Link } from 'react-router-dom';
import { BrandWordmark } from './brand/BrandMark';

function Footer() {
    return (
        <footer className="footer">
            <div className="footer-content">
                <div className="footer-brand">
                    <Link to="/" className="nav-logo" aria-label="DriveDeal home"><BrandWordmark size={26} /></Link>
                    <p>Pakistan's new-car deal intelligence marketplace. Compare complete dealer offers for the exact car you want.</p>
                </div>

                <div className="footer-col">
                    <h4>Marketplace</h4>
                    <ul>
                        <li><Link to="/cars">Browse cars</Link></li>
                        <li><Link to="/#how-it-works">How it works</Link></li>
                        <li><Link to="/#deal-score">Deal Score</Link></li>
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
                        <li><Link to="/login">Sign in</Link></li>
                        <li><Link to="/signup">Create account</Link></li>
                        <li><Link to="/profile">Your profile</Link></li>
                    </ul>
                </div>
            </div>
            <div className="footer-bottom">
                <span>© {new Date().getFullYear()} DriveDeal. All rights reserved.</span>
                <span>Dealers, offers and prices marked DEMO are illustrative data for this MVP.</span>
            </div>
        </footer>
    );
}

export default Footer;
