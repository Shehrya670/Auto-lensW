import React, { useEffect, useState } from 'react';
import { FaCalculator, FaInfoCircle } from 'react-icons/fa';
import api from '../../api';
import { formatPKR } from '../../lib/format';

const PROVINCES = [
    { value: 'ict', label: 'Islamabad (ICT)' },
    { value: 'punjab', label: 'Punjab' },
    { value: 'sindh', label: 'Sindh' },
    { value: 'kp', label: 'Khyber Pakhtunkhwa' },
];

/**
 * Interactive Pakistani Provincial On-Road Cost Estimator (Module G: FR-MKT-04)
 * Supports Filer vs. Non-Filer, ICT/Punjab/Sindh/KP, Transfer vs. New Registration,
 * and handles missing engine_cc honestly with an interactive cc input fallback.
 */
function OnRoadCostEstimator({ askingPrice, engineCc, defaultCity = '' }) {
    const guessProvince = (city) => {
        const c = String(city || '').toLowerCase();
        if (c.includes('lahore') || c.includes('rawalpindi') || c.includes('faisalabad') || c.includes('multan')) return 'punjab';
        if (c.includes('karachi') || c.includes('hyderabad')) return 'sindh';
        if (c.includes('peshawar') || c.includes('abbottabad')) return 'kp';
        return 'ict';
    };

    const [province, setProvince] = useState(guessProvince(defaultCity));
    const [regType, setRegType] = useState('transfer');
    const [isFiler, setIsFiler] = useState(true);
    const [customCc, setCustomCc] = useState(engineCc ? String(engineCc) : '');
    const [estimate, setEstimate] = useState(null);

    useEffect(() => {
        if (!askingPrice) return undefined;
        let alive = true;
        const params = {
            asking_price: askingPrice,
            province,
            reg_type: regType,
            is_filer: isFiler,
        };
        if (customCc && Number(customCc) > 0) params.engine_cc = Number(customCc);

        Promise.resolve(api.get('/tax-schedules/estimate', { params }))
            .then((res) => {
                if (alive && res?.data?.estimate) setEstimate(res.data.estimate);
            })
            .catch(() => {});
        return () => { alive = false; };
    }, [askingPrice, province, regType, isFiler, customCc]);

    return (
        <div className="showroom-card" aria-label="On-Road Cost Estimator">
            <h3><FaCalculator aria-hidden="true" /> On-Road Cost Estimator</h3>
            <div className="tax-controls">
                <label className="field">
                    <span>Province</span>
                    <select value={province} onChange={(e) => setProvince(e.target.value)} aria-label="Tax province">
                        {PROVINCES.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
                    </select>
                </label>
                <div className="tax-toggle-row">
                    <div className="voiceover-lang-toggle" role="group" aria-label="Tax filer status">
                        <button type="button" className={`lang-btn${isFiler ? ' active' : ''}`} aria-pressed={isFiler} onClick={() => setIsFiler(true)}>
                            Filer
                        </button>
                        <button type="button" className={`lang-btn${!isFiler ? ' active' : ''}`} aria-pressed={!isFiler} onClick={() => setIsFiler(false)}>
                            Non-Filer
                        </button>
                    </div>
                    <select value={regType} onChange={(e) => setRegType(e.target.value)} aria-label="Registration type" className="tax-reg-select">
                        <option value="transfer">Transfer</option>
                        <option value="new">New Reg.</option>
                    </select>
                </div>

                {(!engineCc || estimate?.status === 'missing_engine_cc') && (
                    <label className="field">
                        <span>Engine Displacement (cc)</span>
                        <input
                            type="number"
                            min="50"
                            max="10000"
                            placeholder="e.g., 1598"
                            value={customCc}
                            onChange={(e) => setCustomCc(e.target.value)}
                        />
                    </label>
                )}
            </div>

            {estimate?.status === 'missing_engine_cc' && (
                <p className="capture-hint" role="status">{estimate.message}</p>
            )}

            {estimate?.status === 'estimated' && (
                <div className="tax-breakdown">
                    <dl className="tax-list">
                        <div><dt>Vehicle Price</dt><dd>{formatPKR(estimate.asking_price)}</dd></div>
                        <div><dt>Transfer / Reg. Fee</dt><dd>{formatPKR(estimate.breakdown.registration_or_transfer_fee)}</dd></div>
                        <div><dt>Withholding Tax ({isFiler ? 'Filer' : 'Non-Filer'})</dt><dd>{formatPKR(estimate.breakdown.withholding_tax)}</dd></div>
                        <div><dt>Annual Token Tax</dt><dd>{formatPKR(estimate.breakdown.token_tax_annual)}</dd></div>
                        <div className="tax-total"><dt>Estimated On-Road</dt><dd>{formatPKR(estimate.estimated_on_road_total)}</dd></div>
                    </dl>
                    {!isFiler && estimate.filer_savings > 0 && (
                        <p className="tax-savings-hint">Active tax filers save {formatPKR(estimate.filer_savings)} in WHT.</p>
                    )}
                    <p className="condition-disclaimer">
                        <FaInfoCircle aria-hidden="true" /> Effective {estimate.effective_date}. {estimate.disclaimer}
                    </p>
                </div>
            )}
        </div>
    );
}

export default OnRoadCostEstimator;
