import React, { useState } from 'react';
import { FaCheckCircle, FaExclamationTriangle, FaSearch, FaShieldAlt } from 'react-icons/fa';
import api from '../../api';

/**
 * Standalone Direct JDM Chassis Verification Page (/verify-chassis)
 * Covers FR-DOC-07 & UC-15: Buyers & sellers can verify Japanese auction history,
 * translate diagram codes (A1–A3, U1–U3, W1–W3, X/XX) in English & Urdu, and detect
 * odometer rollbacks or forged paper auction sheets without needing a paper upload.
 */
function ChassisLookupPage() {
    const [chassis, setChassis] = useState('');
    const [mileage, setMileage] = useState('');
    const [claimedGrade, setClaimedGrade] = useState('');
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const [report, setReport] = useState(null);
    const [stolenCheck, setStolenCheck] = useState(null);

    const handleSubmit = async (e) => {
        e.preventDefault();
        setError('');
        setReport(null);
        setStolenCheck(null);
        setLoading(true);
        try {
            const [res, sRes] = await Promise.all([
                api.post('/verify/jdm-chassis', {
                    chassis_number: chassis.trim(),
                    listing_mileage_km: mileage ? Number(mileage) : undefined,
                    paper_claimed_grade: claimedGrade || undefined,
                }),
                Promise.resolve(api.post('/verify/stolen-check', { chassis_or_reg: chassis.trim() })).catch(() => null),
            ]);
            setReport(res.data.report);
            if (sRes?.data?.check) setStolenCheck(sRes.data.check);
        } catch (err) {
            setError(err.response?.data?.error || 'Could not verify this chassis number.');
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="capture-page">
            <div className="capture-header">
                <div>
                    <span className="eyebrow"><FaShieldAlt aria-hidden="true" /> Module E • JDM Anti-Fraud Engine</span>
                    <h1>Direct JDM Auction Chassis Verification</h1>
                    <p className="capture-subtitle">
                        Verify genuine Japanese auction grades, historical mileage, and translated diagram symbols (English & Urdu) directly by chassis number — even without a paper auction sheet.
                    </p>
                </div>
            </div>

            <form className="capture-card" onSubmit={handleSubmit}>
                <div className="capture-form-grid">
                    <label className="field">
                        <span>Japanese Chassis Number *</span>
                        <input
                            name="chassis_number"
                            placeholder="e.g., NZE161-7123456 or A200S-0014821"
                            value={chassis}
                            onChange={(e) => setChassis(e.target.value)}
                            required
                        />
                    </label>
                    <label className="field">
                        <span>Current Listed Odometer (km, optional)</span>
                        <input
                            name="listing_mileage_km"
                            type="number"
                            min="0"
                            placeholder="e.g., 45000"
                            value={mileage}
                            onChange={(e) => setMileage(e.target.value)}
                        />
                    </label>
                    <label className="field">
                        <span>Paper Sheet Claimed Grade (optional)</span>
                        <select name="paper_claimed_grade" value={claimedGrade} onChange={(e) => setClaimedGrade(e.target.value)}>
                            <option value="">Not comparing a paper sheet</option>
                            <option value="5">Grade 5</option>
                            <option value="4.5">Grade 4.5</option>
                            <option value="4">Grade 4</option>
                            <option value="3.5">Grade 3.5</option>
                            <option value="3">Grade 3</option>
                            <option value="R">Grade R</option>
                        </select>
                    </label>
                </div>

                {error && <div className="alert alert-error" role="alert" style={{ marginTop: '1rem' }}>{error}</div>}

                <div className="capture-controls-row" style={{ marginTop: '1rem' }}>
                    <button type="submit" className="btn btn-primary" disabled={loading}>
                        <FaSearch aria-hidden="true" /> {loading ? 'Checking Japanese Master Feed…' : 'Verify Chassis Record'}
                    </button>
                </div>
            </form>

            {report && (
                <section className="capture-card" style={{ marginTop: '1.25rem' }} aria-label="JDM Verification Report">
                    <div className="cert-header-strip">
                        <div>
                            <span className={`badge ${report.is_flagged ? 'badge-danger' : 'badge-pistachio'}`}>
                                {report.is_flagged ? <><FaExclamationTriangle aria-hidden="true" /> Tampering / Discrepancy Flagged</> : <><FaCheckCircle aria-hidden="true" /> Auction Record Verified</>}
                            </span>
                            <h2 style={{ marginTop: '0.5rem' }}>{report.chassis_number} — Grade {report.overall_grade}</h2>
                            <p className="capture-subtitle">
                                {report.auction_house} (Lot #{report.lot_number}, {report.auction_date}) · Interior Grade {report.interior_grade} · Auction Mileage: <strong>{Number(report.auction_mileage_km).toLocaleString('en-US')} km</strong>
                            </p>
                        </div>
                    </div>

                    {report.tampering_flags?.length > 0 && (
                        <div className="alert alert-error" role="alert" style={{ margin: '1rem 0' }}>
                            <FaExclamationTriangle aria-hidden="true" />
                            <div>
                                <strong>Fraud & Discrepancy Flags:</strong>
                                <ul>
                                    {report.tampering_flags.map((f, i) => (
                                        <li key={`${f.code}-${i}`}>
                                            <strong>{f.code}:</strong> {f.message_en}
                                            {f.message_ur && <div dir="rtl">{f.message_ur}</div>}
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        </div>
                    )}

                    <div className="cert-section-box" style={{ marginTop: '0.85rem' }}>
                        <h4>Inspector Remarks (English & Urdu)</h4>
                        <p>{report.remarks_en}</p>
                        <p dir="rtl" className="cert-remark rtl">{report.remarks_ur}</p>
                    </div>

                    {report.decoded_symbols?.length > 0 && (
                        <div className="cert-section-box" style={{ marginTop: '0.85rem' }}>
                            <h4>Decoded Japanese Auction Diagram Marks</h4>
                            <ul className="jdm-symbol-list">
                                {report.decoded_symbols.map((s, idx) => (
                                    <li key={`${s.code}-${idx}`}>
                                        <span className={`severity-pill severity-${s.severity || 'minor'}`}>{s.code}</span>
                                        <span>
                                            {s.panel ? <strong>{s.panel.replace(/_/g, ' ')}: </strong> : null}
                                            {s.en} — <span dir="rtl">{s.ur}</span>
                                        </span>
                                    </li>
                                ))}
                            </ul>
                        </div>
                    )}
                    {stolenCheck && (
                        <div className={`alert ${stolenCheck.status === 'flagged' ? 'alert-error' : 'alert-info'}`} role="status" style={{ marginTop: '0.85rem' }}>
                            <strong>Stolen / Snatched Registry Check ({stolenCheck.registry_source}):</strong>{' '}
                            {stolenCheck.status.toUpperCase()} — {stolenCheck.notes}
                        </div>
                    )}
                </section>
            )}
        </div>
    );
}

export default ChassisLookupPage;
