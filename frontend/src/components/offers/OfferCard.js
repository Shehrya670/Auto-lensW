import React, { useState } from 'react';
import { FaCheckCircle, FaChevronDown, FaInfoCircle } from 'react-icons/fa';
import { formatPKR, formatDays, availabilityLabel, FACTOR_LABELS } from '../../lib/format';

export const COST_LINES = [
    ['base_price', 'Base price', 1],
    ['discount_amount', 'Discount', -1],
    ['additional_charges', 'Additional charges', 1],
    ['insurance_cost', 'Insurance', 1],
    ['registration_cost', 'Registration', 1],
    ['other_costs', 'Other disclosed costs', 1],
];

export function costValue(cost, field, sign) {
    const v = cost[field];
    if (v === null || v === undefined) return <span className="not-provided">Not provided</span>;
    if (sign < 0 && v > 0) return `− ${formatPKR(v)}`;
    return formatPKR(v);
}

export function DealerBadge({ dealer }) {
    if (dealer.is_demo) return <span className="badge badge-demo" title="Fictional dealership created for demo data">Demo dealer</span>;
    if (dealer.verification_status === 'verified') return <span className="badge badge-solid"><FaCheckCircle aria-hidden="true" /> Verified</span>;
    return <span className="badge badge-muted">Unverified</span>;
}

export function TotalCost({ cost }) {
    if (cost.is_complete) return <>{formatPKR(cost.disclosed_total)}</>;
    return (
        <>
            {formatPKR(cost.disclosed_total)}
            <small className="total-note">+ {cost.missing_fields.length} cost{cost.missing_fields.length === 1 ? '' : 's'} not provided</small>
        </>
    );
}

export function FactorBars({ factors }) {
    return (
        <div className="factor-list">
            {Object.keys(FACTOR_LABELS).map((key) => {
                const f = factors[key];
                return (
                    <div className="factor-row" key={key}>
                        <span className="label">{FACTOR_LABELS[key]}</span>
                        <span className="bar" title={f.score === null ? 'Not scored' : `${f.score}/100`}>
                            <i style={{ width: `${f.score ?? 0}%` }} />
                        </span>
                        <span className="value">{f.score === null ? '—' : Math.round(f.score)}</span>
                        <span className="factor-note">
                            {f.score === null ? `${f.note || 'Not scored'} · weight shared with other factors` : `${f.effective_weight}% weight${f.note ? ` · ${f.note}` : ''}`}
                        </span>
                    </div>
                );
            })}
        </div>
    );
}

function OfferCard({ offer, selected, onToggleCompare, compareDisabled, onRequest }) {
    const [open, setOpen] = useState(offer.score.rank === 1);
    const { dealer, cost, score } = offer;
    const detailsId = `offer-${offer.id}-details`;

    return (
        <article className={`offer-card${score.rank === 1 ? ' is-top' : ''}`} aria-label={`Offer from ${dealer.name}, rank ${score.rank}`}>
            <div className="offer-main">
                <div className="offer-rank" aria-hidden="true">#{score.rank}</div>

                <div className="offer-dealer">
                    <div className="offer-dealer-name">{dealer.name}</div>
                    <div className="offer-badges">
                        <DealerBadge dealer={dealer} />
                        {offer.is_sponsored && <span className="badge" title="Paid placement — has no effect on the Deal Score">Sponsored</span>}
                        <span className="badge badge-muted">{offer.city}</span>
                    </div>
                </div>

                <div className="offer-metric">
                    <span className="k">Total purchase cost</span>
                    <span className="v num"><TotalCost cost={cost} /></span>
                </div>
                <div className="offer-metric">
                    <span className="k">Availability</span>
                    <span className={`v${offer.availability_status === 'in_stock' ? ' in-stock' : ''}`}>{availabilityLabel(offer.availability_status)}</span>
                </div>
                <div className="offer-metric">
                    <span className="k">Delivery</span>
                    <span className="v">{formatDays(offer.delivery_estimate_days)}</span>
                </div>
                <div className="offer-metric">
                    <span className="k">Deal Score</span>
                    <span className="v">
                        <span className="score-pill">{Math.round(score.total)}<small>/100</small></span>
                        {score.is_estimated && <small className="total-note">Estimated</small>}
                    </span>
                </div>

                <div className="offer-actions">
                    <label className={`compare-check${compareDisabled && !selected ? ' disabled' : ''}`}>
                        <input type="checkbox" checked={selected} disabled={compareDisabled && !selected}
                            onChange={() => onToggleCompare(offer.id)} />
                        Compare
                    </label>
                    <button type="button" className="btn btn-primary btn-sm" onClick={() => onRequest(offer, 'quotation')}>
                        Request quotation
                    </button>
                </div>
            </div>

            {score.rank === 1 && <p className="offer-why"><strong>Why #1:</strong> {score.explanation.replace(/^Ranked #1 because /, '')}</p>}

            <button type="button" className="offer-toggle" aria-expanded={open} aria-controls={detailsId} onClick={() => setOpen(!open)}>
                {open ? 'Hide' : 'Show'} cost breakdown &amp; score details
                <FaChevronDown aria-hidden="true" style={{ transform: open ? 'rotate(180deg)' : 'none' }} />
            </button>

            {open && (
                <div className="offer-details" id={detailsId}>
                    <div>
                        <h4>Cost breakdown</h4>
                        <table className="cost-table">
                            <tbody>
                                {COST_LINES.map(([field, label, sign]) => (
                                    <tr key={field}><th scope="row">{label}</th><td>{costValue(cost, field, sign)}</td></tr>
                                ))}
                                {cost.other_costs_note && cost.other_costs ? (
                                    <tr><th scope="row" className="sub">Covers</th><td className="sub">{cost.other_costs_note}</td></tr>
                                ) : null}
                                <tr className="total"><th scope="row">Total of disclosed costs</th><td>{formatPKR(cost.disclosed_total)}</td></tr>
                                {!cost.is_complete && (
                                    <tr className="sub"><th scope="row">Estimate used for scoring</th><td>{formatPKR(cost.estimated_total)}</td></tr>
                                )}
                            </tbody>
                        </table>

                        <h4>Booking &amp; terms</h4>
                        <dl className="terms-list">
                            <dt>Booking amount</dt><dd>{formatPKR(offer.booking_amount, 'Not stated')}</dd>
                            <dt>Booking refundable</dt>
                            <dd>{offer.booking_refundable === null ? 'Not stated' : offer.booking_refundable ? 'Yes' : 'No'}</dd>
                            <dt>Payment terms</dt><dd>{offer.payment_terms || 'Not stated'}</dd>
                            <dt>Refund policy</dt><dd>{offer.refund_policy || 'Not stated'}</dd>
                            <dt>Colour</dt><dd>{offer.colour || 'Not stated'}</dd>
                            <dt>Offer valid until</dt><dd>{new Date(offer.offer_expiry).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</dd>
                        </dl>
                    </div>

                    <div>
                        <h4>Deal Score · {Math.round(score.total)}/100</h4>
                        <p className="score-explanation">{score.explanation}</p>
                        <FactorBars factors={score.factors} />
                        {score.missing_data.length > 0 && (
                            <div className="missing-box">
                                <h5><FaInfoCircle aria-hidden="true" /> Missing information</h5>
                                <ul>{score.missing_data.map((m) => <li key={m}>{m}</li>)}</ul>
                            </div>
                        )}
                        <div className="offer-detail-actions">
                            <button type="button" className="btn btn-outline btn-sm" onClick={() => onRequest(offer, 'contact')}>Contact dealer</button>
                        </div>
                    </div>
                </div>
            )}
        </article>
    );
}

export default OfferCard;
