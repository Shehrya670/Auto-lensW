import React, { useMemo, useState } from 'react';
import { FaCalculator, FaGasPump } from 'react-icons/fa';
import api from '../../api';
import { formatPKR } from '../../lib/format';

/**
 * Car Finance / Monthly Installment Calculator (PakWheels benchmark — FR-FIN-02)
 * + Quick Total Cost of Ownership (TCO) Tab (FR-PRICE-05)
 * + Bank Pre-Qualification Phase 2 Stub trigger.
 */
function CarFinanceCalculator({ vehicleId, askingPrice = 0, fuelType = 'petrol', city = 'Islamabad' }) {
    const [tab, setTab] = useState('finance');
    const [downPct, setDownPct] = useState(30);
    const [tenureYears, setTenureYears] = useState(5);
    const [financingType, setFinancingType] = useState('islamic_ijarah');
    const [ratePct, setRatePct] = useState(17.75);
    const [monthlyKm, setMonthlyKm] = useState(1200);
    const [prequalMsg, setPrequalMsg] = useState('');
    const [coverageType, setCoverageType] = useState('comprehensive');
    const [insuranceMsg, setInsuranceMsg] = useState('');

    const calc = useMemo(() => {
        const price = Math.max(0, Number(askingPrice) || 0);
        const downPayment = Math.round((price * downPct) / 100);
        const principal = Math.max(0, price - downPayment);
        const months = tenureYears * 12;
        const r = ratePct / 100 / 12;
        const baseMonthly = principal > 0
            ? (r === 0 ? principal / months : (principal * r * Math.pow(1 + r, months)) / (Math.pow(1 + r, months) - 1))
            : 0;
        const monthlyIns = Math.round((price * 0.0175) / 12);
        return {
            downPayment,
            principal,
            baseMonthly: Math.round(baseMonthly),
            monthlyIns,
            totalMonthly: Math.round(baseMonthly + monthlyIns),
        };
    }, [askingPrice, downPct, tenureYears, ratePct]);

    const tco = useMemo(() => {
        const eff = { hybrid: 22, phev: 28, electric: 35, petrol: 12, diesel: 14 }[String(fuelType).toLowerCase()] || 12;
        const fuel = Math.round((monthlyKm / eff) * 270);
        const ins = Math.round(((Number(askingPrice) || 0) * 0.0175) / 12);
        const token = 420;
        return { eff, fuel, ins, token, total: fuel + ins + token };
    }, [askingPrice, fuelType, monthlyKm]);

    const handlePrequal = async () => {
        try {
            const res = await api.post('/stubs/bank-prequal', {
                vehicle_id: vehicleId || null,
                city: city || 'Islamabad',
                employment_type: 'salaried',
                monthly_income: Math.max(100000, calc.totalMonthly * 3),
                down_payment: calc.downPayment,
                tenure_years: tenureYears,
            });
            setPrequalMsg(res.data?.note || 'Pre-qualification saved (Phase 2 stub).');
        } catch (err) {
            setPrequalMsg(err.response?.data?.error || 'Could not queue pre-qualification.');
        }
    };

    const handleInsuranceQuote = async () => {
        try {
            const res = await api.post('/stubs/insurance-quote', {
                vehicle_id: vehicleId || null,
                vehicle_value: Math.round(Number(askingPrice) || 0),
                coverage_type: coverageType,
            });
            const est = res.data?.estimated_annual_premium_pkr;
            setInsuranceMsg(
                `${est ? `Est. ${formatPKR(est)}/yr (${coverageType}). ` : ''}${res.data?.note || 'Stub queued.'}`
            );
        } catch (err) {
            setInsuranceMsg(err.response?.data?.error || 'Could not request insurance quote.');
        }
    };

    if (!askingPrice) return null;

    return (
        <div className="showroom-card" aria-label="Car finance and ownership calculator">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.65rem' }}>
                <h3 style={{ margin: 0 }}>
                    {tab === 'finance' ? <><FaCalculator aria-hidden="true" /> Finance Plan</> : <><FaGasPump aria-hidden="true" /> Monthly TCO</>}
                </h3>
                <div className="voiceover-lang-toggle" role="tablist">
                    <button type="button" role="tab" aria-selected={tab === 'finance'} className={`lang-btn${tab === 'finance' ? ' active' : ''}`} onClick={() => setTab('finance')}>Loan</button>
                    <button type="button" role="tab" aria-selected={tab === 'tco'} className={`lang-btn${tab === 'tco' ? ' active' : ''}`} onClick={() => setTab('tco')}>TCO</button>
                </div>
            </div>

            {tab === 'finance' ? (
                <div className="tax-estimator-body">
                    <label className="field">
                        <span>Plan Type</span>
                        <select
                            value={financingType}
                            onChange={(e) => {
                                const val = e.target.value;
                                setFinancingType(val);
                                setRatePct(val === 'conventional' ? 18.5 : val === 'islamic_ijarah' ? 17.75 : 17.25);
                            }}
                        >
                            <option value="islamic_ijarah">Islamic Car Ijarah (17.75%)</option>
                            <option value="islamic_murabaha">Diminishing Musharakah (17.25%)</option>
                            <option value="conventional">Conventional Auto Loan (18.5%)</option>
                        </select>
                    </label>
                    <label className="field">
                        <span>Down Payment: {downPct}% ({formatPKR(calc.downPayment)})</span>
                        <input type="range" min="10" max="70" step="5" value={downPct} onChange={(e) => setDownPct(Number(e.target.value))} />
                    </label>
                    <label className="field">
                        <span>Tenure: {tenureYears} year{tenureYears === 1 ? '' : 's'} ({tenureYears * 12} mo)</span>
                        <input type="range" min="1" max="7" step="1" value={tenureYears} onChange={(e) => setTenureYears(Number(e.target.value))} />
                    </label>
                    <dl className="spec-list" style={{ marginTop: '0.35rem' }}>
                        <div><dt>Principal + Markup</dt><dd>{formatPKR(calc.baseMonthly)}/mo</dd></div>
                        <div><dt>Est. Insurance</dt><dd>{formatPKR(calc.monthlyIns)}/mo</dd></div>
                    </dl>
                    <div className="tax-total-row">
                        <span>Est. Monthly</span>
                        <strong>{formatPKR(calc.totalMonthly)}/mo</strong>
                    </div>
                    <button type="button" className="btn btn-outline btn-sm btn-full" onClick={handlePrequal}>
                        Request Bank Pre-Qualification (Beta)
                    </button>
                    {prequalMsg && <p className="capture-hint" role="status">{prequalMsg}</p>}
                </div>
            ) : (
                <div className="tax-estimator-body">
                    <label className="field">
                        <span>Monthly Driving: {monthlyKm.toLocaleString('en-US')} km (~{tco.eff} km/L {fuelType})</span>
                        <input type="range" min="300" max="4000" step="100" value={monthlyKm} onChange={(e) => setMonthlyKm(Number(e.target.value))} />
                    </label>
                    <dl className="spec-list">
                        <div><dt>Est. Fuel</dt><dd>{formatPKR(tco.fuel)}</dd></div>
                        <div><dt>Insurance</dt><dd>{formatPKR(tco.ins)}</dd></div>
                        <div><dt>Token Tax</dt><dd>{formatPKR(tco.token)}</dd></div>
                    </dl>
                    <div className="tax-total-row">
                        <span>Est. Monthly Running</span>
                        <strong>{formatPKR(tco.total)}/mo</strong>
                    </div>
                    <label className="field" style={{ marginTop: '0.5rem' }}>
                        <span>Insurance / Takaful Coverage</span>
                        <select value={coverageType} onChange={(e) => setCoverageType(e.target.value)}>
                            <option value="comprehensive">Comprehensive</option>
                            <option value="takaful">Islamic Takaful</option>
                            <option value="third_party">Third-Party Liability</option>
                        </select>
                    </label>
                    <button type="button" className="btn btn-outline btn-sm btn-full" onClick={handleInsuranceQuote}>
                        Get Insurance / Takaful Quote (Beta)
                    </button>
                    {insuranceMsg && <p className="capture-hint" role="status">{insuranceMsg}</p>}
                </div>
            )}
        </div>
    );
}

export default CarFinanceCalculator;
