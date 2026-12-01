import React, { forwardRef } from 'react';
import { FaTimes } from 'react-icons/fa';
import { formatPKR, formatDays, availabilityLabel, FACTOR_LABELS } from '../../lib/format';
import { COST_LINES, costValue, DealerBadge } from './OfferCard';

const bestOf = (offers, get, dir = 1) => {
    const vals = offers.map(get).filter((v) => v !== null && v !== undefined);
    if (vals.length < 2) return null;
    return dir > 0 ? Math.min(...vals) : Math.max(...vals);
};

/** Side-by-side comparison of up to 3 offers for the same variant. */
const ComparePanel = forwardRef(function ComparePanel({ offers, onRemove, onClose, onRequest }, ref) {
    const bestTotal = bestOf(offers.filter((o) => o.cost.is_complete), (o) => o.cost.disclosed_total);
    const bestScore = bestOf(offers, (o) => o.score.total, -1);
    const bestDelivery = bestOf(offers, (o) => o.delivery_estimate_days);
    const mark = (cond) => (cond ? 'col-best' : undefined);

    return (
        <section className="table-card compare-panel" ref={ref} tabIndex={-1} aria-label="Offer comparison">
            <div className="table-card-head">
                <h4>Comparing {offers.length} offers</h4>
                <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>Close <FaTimes aria-hidden="true" /></button>
            </div>
            <div className="table-scroll">
                <table className="data-table compare-table">
                    <thead>
                        <tr>
                            <th scope="col">Offer</th>
                            {offers.map((o) => (
                                <th scope="col" key={o.id}>
                                    <div className="compare-dealer">
                                        <span>{o.dealer.name}</span>
                                        <button type="button" className="icon-btn" aria-label={`Remove ${o.dealer.name} from comparison`} onClick={() => onRemove(o.id)}>
                                            <FaTimes aria-hidden="true" />
                                        </button>
                                    </div>
                                </th>
                            ))}
                        </tr>
                    </thead>
                    <tbody>
                        <tr><td>Dealer status</td>{offers.map((o) => <td key={o.id}><DealerBadge dealer={o.dealer} /></td>)}</tr>
                        <tr>
                            <td>Deal Score</td>
                            {offers.map((o) => (
                                <td key={o.id} className={mark(o.score.total === bestScore)}>
                                    <strong>{Math.round(o.score.total)}</strong>/100{o.score.is_estimated ? ' (est.)' : ''}
                                </td>
                            ))}
                        </tr>
                        {COST_LINES.map(([field, label, sign]) => (
                            <tr key={field}><td>{label}</td>{offers.map((o) => <td key={o.id}>{costValue(o.cost, field, sign)}</td>)}</tr>
                        ))}
                        <tr className="total-row">
                            <td>Total purchase cost</td>
                            {offers.map((o) => (
                                <td key={o.id} className={mark(o.cost.is_complete && o.cost.disclosed_total === bestTotal)}>
                                    {o.cost.is_complete ? formatPKR(o.cost.disclosed_total) : 'Incomplete'}
                                </td>
                            ))}
                        </tr>
                        <tr><td>Availability</td>{offers.map((o) => <td key={o.id}>{availabilityLabel(o.availability_status)}</td>)}</tr>
                        <tr>
                            <td>Delivery</td>
                            {offers.map((o) => (
                                <td key={o.id} className={mark(o.delivery_estimate_days !== null && o.delivery_estimate_days === bestDelivery)}>
                                    {formatDays(o.delivery_estimate_days)}
                                </td>
                            ))}
                        </tr>
                        <tr><td>Booking amount</td>{offers.map((o) => <td key={o.id}>{formatPKR(o.booking_amount, 'Not stated')}</td>)}</tr>
                        <tr>
                            <td>Refundable booking</td>
                            {offers.map((o) => <td key={o.id}>{o.booking_refundable === null ? <span className="not-provided">Not stated</span> : o.booking_refundable ? 'Yes' : 'No'}</td>)}
                        </tr>
                        <tr><td>Payment terms</td>{offers.map((o) => <td key={o.id} className="wrap">{o.payment_terms || 'Not stated'}</td>)}</tr>
                        <tr>
                            <td>Offer expires</td>
                            {offers.map((o) => <td key={o.id}>{new Date(o.offer_expiry).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</td>)}
                        </tr>
                        {Object.keys(FACTOR_LABELS).map((k) => (
                            <tr key={k}>
                                <td>Score · {FACTOR_LABELS[k]}</td>
                                {offers.map((o) => <td key={o.id}>{o.score.factors[k].score === null ? '—' : Math.round(o.score.factors[k].score)}</td>)}
                            </tr>
                        ))}
                        <tr>
                            <td />
                            {offers.map((o) => (
                                <td key={o.id}>
                                    <button type="button" className="btn btn-primary btn-sm" onClick={() => onRequest(o, 'quotation')}>Request quotation</button>
                                </td>
                            ))}
                        </tr>
                    </tbody>
                </table>
            </div>
            <p className="table-note">Highlighted cells are the best value in that row. A total is only compared when the dealer disclosed every cost.</p>
        </section>
    );
});

export default ComparePanel;
