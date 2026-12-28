import React from 'react';
import { Link } from 'react-router-dom';
import {
    FaArrowRight, FaCalculator, FaCamera, FaCheck, FaComments,
    FaCube, FaFileAlt, FaHandshake, FaShieldAlt, FaVolumeUp,
} from 'react-icons/fa';

function LandingPage() {
    return (
        <div className="landing">
            {/* Hero */}
            <section className="hero-section">
                <div className="container hero-grid">
                    <div>
                        <span className="hero-badge"><FaShieldAlt aria-hidden="true" /> Used &amp; JDM 3D Verified Marketplace · Free Launch</span>
                        <h1 className="hero-title">
                            Inspect every car in <span className="highlight-mark">true 3D</span> before you visit.
                        </h1>
                        <p className="hero-subtitle">
                            AutoLens turns any smartphone walk-around into a 360° &amp; free-orbit 3D showroom with AI condition mapping, verified JDM auction &amp; Excise checks, bilingual Urdu/English voiceovers, and safe privacy-first offers.
                        </p>
                        <div className="hero-cta-row">
                            <Link to="/cars" className="btn btn-primary btn-lg">
                                Browse 3D Cars <FaArrowRight aria-hidden="true" />
                            </Link>
                            <Link to="/verify-chassis" className="btn btn-outline btn-lg">
                                Verify JDM Chassis
                            </Link>
                            <Link to="/valuation" className="btn btn-outline btn-lg">
                                Value My Car
                            </Link>
                        </div>
                    </div>

                    <div className="hero-visual">
                        <div className="hero-photo">
                            <img src="/images/hero-cars.jpg" alt="Verified used and JDM vehicles on AutoLens 3D showroom" />
                        </div>
                        <aside className="hero-score-card" aria-label="AutoLens Trust Layers">
                            <header>
                                <h4>AutoLens Verified</h4>
                                <span className="score-pill">3D<small>+OCR</small></span>
                            </header>
                            <ul className="check-list" style={{ margin: '0.5rem 0 0', fontSize: '0.84rem' }}>
                                <li><FaCheck aria-hidden="true" /> Live camera-only 360° &amp; free-orbit 3D</li>
                                <li><FaCheck aria-hidden="true" /> JDM auction grade &amp; mileage check</li>
                                <li><FaCheck aria-hidden="true" /> AI defect pins + 200-pt inspection</li>
                                <li><FaCheck aria-hidden="true" /> Privacy chat &amp; anti-scam protection</li>
                            </ul>
                        </aside>
                    </div>
                </div>
            </section>

            {/* Core Pillars */}
            <section className="section section-tinted" id="how-it-works">
                <div className="container">
                    <div className="section-head center">
                        <span className="eyebrow">How AutoLens Works</span>
                        <h2 className="section-title">Global-standard trust, built for Pakistan.</h2>
                        <p className="section-subtitle">
                            From Islamabad and Lahore to Karachi — buy and sell verified used and JDM cars without fake photos, tampered auction sheets, or token scams.
                        </p>
                    </div>
                    <div className="steps-grid">
                        <div className="step-card">
                            <div className="step-no">1</div>
                            <h3><FaCamera aria-hidden="true" /> Guided 3-Min Scan</h3>
                            <p>AR silhouettes guide exterior 360°, interior cabin panorama, and tamper-evident odometer/engine proof shots — with offline-resumable uploads.</p>
                        </div>
                        <div className="step-card">
                            <div className="step-no">2</div>
                            <h3><FaCube aria-hidden="true" /> Dual-Engine 3D + Spin</h3>
                            <p>Fast 360° studio-lit spin for WhatsApp 4G browsers, paired with WebGL 3D Gaussian Splatting for true free-orbit inspection on modern phones.</p>
                        </div>
                        <div className="step-card">
                            <div className="step-no">3</div>
                            <h3><FaFileAlt aria-hidden="true" /> JDM &amp; Excise OCR</h3>
                            <p>Cross-check Japanese auction sheets and Pakistani smart cards with PII redaction, printable QR certificates, and honest MTMIS status flags.</p>
                        </div>
                        <div className="step-card">
                            <div className="step-no">4</div>
                            <h3><FaHandshake aria-hidden="true" /> Safe Closing Tools</h3>
                            <p>Negotiate via privacy-first chat, submit structured offers, book test drives, calculate Islamic/bank finance, and complete biometric transfer checklists.</p>
                        </div>
                    </div>
                </div>
            </section>

            {/* Feature Grid */}
            <section className="section">
                <div className="container">
                    <div className="section-head">
                        <span className="eyebrow">Built to Beat Global Benchmarks</span>
                        <h2 className="section-title">Everything serious buyers and dealers need</h2>
                    </div>
                    <div className="benefit-grid">
                        <div className="benefit-card">
                            <div className="benefit-icon"><FaVolumeUp aria-hidden="true" /></div>
                            <h3>Urdu &amp; English AI Voiceover</h3>
                            <p>30–45 second grounded narration syncs the 3D camera automatically to key highlights, defects, and cabin views.</p>
                        </div>
                        <div className="benefit-card">
                            <div className="benefit-icon"><FaComments aria-hidden="true" /></div>
                            <h3>Privacy Chat &amp; AI Concierge</h3>
                            <p>Keep your phone number hidden until you approve reveal, detect advance-token scams automatically, and get instant listing Q&amp;A.</p>
                        </div>
                        <div className="benefit-card">
                            <div className="benefit-icon"><FaCalculator aria-hidden="true" /></div>
                            <h3>Valuation, Tax &amp; Finance</h3>
                            <p>Filer vs. non-filer provincial transfer tax, Islamic Ijarah / bank installments, monthly TCO, and instant market valuation bands.</p>
                        </div>
                    </div>
                </div>
            </section>

            {/* Dealer CTA */}
            <section className="section" id="dealers" style={{ paddingTop: 0 }}>
                <div className="container">
                    <div className="dealer-cta">
                        <div>
                            <span className="eyebrow">For Dealerships &amp; Individual Sellers</span>
                            <h2>Launch your 3D virtual showroom free.</h2>
                            <p>Publish interactive 360° showrooms, embed players on your website, share rich WhatsApp previews, and track dwell-time &amp; conversion analytics.</p>
                            <div className="actions">
                                <Link to="/signup?role=dealer" className="btn btn-primary">Register Dealership <FaArrowRight aria-hidden="true" /></Link>
                                <Link to="/signup" className="btn btn-outline">Create Seller / Buyer Account</Link>
                            </div>
                        </div>
                        <ul className="dealer-points">
                            <li><FaCheck aria-hidden="true" /> 100% free during AutoLens Launch / FYP period</li>
                            <li><FaCheck aria-hidden="true" /> White-label showroom branding &amp; team roles</li>
                            <li><FaCheck aria-hidden="true" /> Aging inventory alerts (&gt;30 days), offers &amp; booking desk</li>
                        </ul>
                    </div>
                </div>
            </section>
        </div>
    );
}

export default LandingPage;
