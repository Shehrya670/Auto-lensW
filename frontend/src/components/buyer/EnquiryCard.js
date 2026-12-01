import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { FaChevronDown, FaFileInvoice } from 'react-icons/fa';
import { formatPKR } from '../../lib/format';
import { statusBadgeClass, statusLabel, formatDate, OPEN_STATUSES } from './enquiryStatus';

const TYPE_LABEL = { quotation: 'Quotation request', availability: 'Availability request', contact: 'Message' };

function EnquiryCard({ enquiry, onCancel, compact = false }) {
    const [open, setOpen] = useState(false);
    const { car, dealer, quotation } = enquiry;
    const carTitle = `${car.brand} ${car.model} ${car.variant_name}`;
    const breakdown = quotation?.breakdown && typeof quotation.breakdown === 'object'
        ? Object.entries(quotation.breakdown).filter(([k]) => k !== 'note') : [];

    return (
        <article className="enquiry-card" aria-label={`${TYPE_LABEL[enquiry.enquiry_type] || 'Enquiry'} for ${carTitle}`}>
            <header className="enquiry-head">
                <div>
                    <Link to={`/cars/${car.slug}`} className="enquiry-car">{carTitle}</Link>
                    <div className="enquiry-meta">
                        {dealer.name}{dealer.is_demo ? ' · demo dealer' : ''} · {TYPE_LABEL[enquiry.enquiry_type] || 'Enquiry'} · sent {formatDate(enquiry.created_at)}
                    </div>
                </div>
                <span className={statusBadgeClass(enquiry.status)}>{statusLabel(enquiry.status)}</span>
            </header>

            {!compact && enquiry.message && (
                <p className="enquiry-msg"><span>You wrote</span>{enquiry.message}</p>
            )}
            {enquiry.dealer_response && (
                <p className="enquiry-msg reply"><span>Dealer replied {formatDate(enquiry.responded_at)}</span>{enquiry.dealer_response}</p>
            )}
            {!enquiry.dealer_response && enquiry.status === 'new' && !compact && (
                <p className="enquiry-waiting">The dealer hasn’t replied yet. You’ll see their response here.</p>
            )}

            {quotation && (
                <div className="quote-box">
                    <div className="quote-head">
                        <span><FaFileInvoice aria-hidden="true" /> Quotation {quotation.number}</span>
                        <strong className="num">{formatPKR(quotation.total_cost)}</strong>
                    </div>
                    <div className="quote-meta">
                        {quotation.is_expired ? 'Expired' : 'Valid until'} {formatDate(quotation.valid_until)}
                        {!compact && (breakdown.length > 0 || quotation.terms) && (
                            <button type="button" className="link-btn" aria-expanded={open} onClick={() => setOpen(!open)}>
                                {open ? 'Hide details' : 'View details'}
                                <FaChevronDown aria-hidden="true" style={{ transform: open ? 'rotate(180deg)' : 'none' }} />
                            </button>
                        )}
                    </div>
                    {open && (
                        <div className="quote-details">
                            {breakdown.length > 0 && (
                                <table className="cost-table"><tbody>
                                    {breakdown.map(([k, v]) => (
                                        <tr key={k}>
                                            <th scope="row" style={{ textTransform: 'capitalize' }}>{k.replace(/_/g, ' ')}</th>
                                            <td>{typeof v === 'number' ? formatPKR(v) : String(v)}</td>
                                        </tr>
                                    ))}
                                </tbody></table>
                            )}
                            {quotation.terms && <p className="enquiry-waiting">{quotation.terms}</p>}
                        </div>
                    )}
                </div>
            )}

            {!compact && onCancel && OPEN_STATUSES.includes(enquiry.status) && (
                <div className="enquiry-actions">
                    <Link to={`/cars/${car.slug}`} className="btn btn-outline btn-sm">View current offers</Link>
                    <button type="button" className="btn btn-ghost btn-sm danger-text" onClick={() => onCancel(enquiry)}>Withdraw enquiry</button>
                </div>
            )}
        </article>
    );
}

export default EnquiryCard;
