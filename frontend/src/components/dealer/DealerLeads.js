import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { FaEnvelope, FaPhone, FaMapMarkerAlt } from 'react-icons/fa';
import api from '../../api';
import { useDealer } from '../../context/DealerContext';
import { useToast } from '../Toast';
import DealerLayout from './DealerLayout';
import Modal from '../ui/Modal';
import { formatPKR } from '../../lib/format';
import { formatDate } from '../buyer/enquiryStatus';

const TABS = [['open', 'Open'], ['new', 'New'], ['quoted', 'Quoted'], ['closed', 'Closed'], ['cancelled', 'Withdrawn']];
const STATUS = {
    new: ['New', 'badge-accent'], responded: ['Replied', 'badge-soft'], quoted: ['Quoted', 'badge-soft'],
    closed_won: ['Sold', 'badge-solid'], closed_lost: ['Lost', 'badge-muted'], cancelled: ['Withdrawn by buyer', 'badge-muted'],
};
const OPEN = ['new', 'responded', 'quoted'];
const BREAKDOWN = [['base_price', 'Vehicle price', 1], ['discount', 'Discount', -1], ['additional_charges', 'Additional charges', 1],
    ['insurance', 'Insurance', 1], ['registration', 'Registration', 1], ['other_costs', 'Other costs', 1]];
const isoDate = (d) => d.toISOString().slice(0, 10);

function QuotationForm({ lead, onDone, onCancel }) {
    const [items, setItems] = useState({ base_price: lead.offer?.base_price ? String(lead.offer.base_price) : '' });
    const [validUntil, setValidUntil] = useState(isoDate(new Date(Date.now() + 7 * 864e5)));
    const [terms, setTerms] = useState('');
    const [message, setMessage] = useState('');
    const [error, setError] = useState('');
    const [saving, setSaving] = useState(false);
    const total = BREAKDOWN.reduce((s, [k, , sign]) => s + (items[k] ? sign * Number(items[k]) : 0), 0);

    const submit = async (e) => {
        e.preventDefault();
        if (!items.base_price) { setError('Enter the vehicle price.'); return; }
        if (Number(items.discount || 0) > Number(items.base_price)) { setError('Discount cannot exceed the vehicle price.'); return; }
        setSaving(true);
        try {
            const breakdown = Object.fromEntries(BREAKDOWN.filter(([k]) => items[k]).map(([k]) => [k, Number(items[k])]));
            const r = await api.post(`/dealer/leads/${lead.id}/quotation`, {
                breakdown, terms: terms.trim() || undefined, message: message.trim() || undefined,
                valid_until: new Date(`${validUntil}T23:59:00`).toISOString(),
            });
            onDone(r.data.lead, 'Quotation sent to the buyer');
        } catch (ex) {
            setError(ex.response?.data?.error || 'The quotation could not be sent.');
            setSaving(false);
        }
    };

    return (
        <form onSubmit={submit} className="auth-form" noValidate>
            {error && <div className="alert alert-error" role="alert">{error}</div>}
            <div className="form-grid cols-3">
                {BREAKDOWN.map(([k, label]) => (
                    <div className="form-group" key={k}>
                        <label className="form-label" htmlFor={`q-${k}`}>{label}{k === 'base_price' ? '' : ' (optional)'}</label>
                        <input id={`q-${k}`} className="form-input num" inputMode="numeric" value={items[k] || ''}
                            onChange={(e) => { setItems((x) => ({ ...x, [k]: e.target.value.replace(/\D/g, '') })); setError(''); }} />
                    </div>
                ))}
            </div>
            <div className="cost-preview"><div><span>Quotation total</span><strong className="num">{items.base_price ? formatPKR(total) : '—'}</strong></div></div>
            <div className="form-grid">
                <div className="form-group">
                    <label className="form-label" htmlFor="q-valid">Valid until</label>
                    <input id="q-valid" type="date" className="form-input" value={validUntil} min={isoDate(new Date(Date.now() + 864e5))}
                        max={isoDate(new Date(Date.now() + 60 * 864e5))} onChange={(e) => setValidUntil(e.target.value)} />
                </div>
                <div className="form-group">
                    <label className="form-label" htmlFor="q-msg">Message to buyer (optional)</label>
                    <input id="q-msg" className="form-input" maxLength={2000} value={message} onChange={(e) => setMessage(e.target.value)} />
                </div>
                <div className="form-group form-full">
                    <label className="form-label" htmlFor="q-terms">Terms (optional)</label>
                    <textarea id="q-terms" className="form-textarea short" maxLength={2000} value={terms} onChange={(e) => setTerms(e.target.value)} placeholder="Payment method, what is included, delivery conditions…" />
                </div>
            </div>
            <div className="modal-actions">
                <button type="button" className="btn btn-outline" onClick={onCancel}>Cancel</button>
                <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Sending…' : 'Send quotation'}</button>
            </div>
        </form>
    );
}

function LeadCard({ lead, readOnly, focused, onUpdated, onQuote, onClose }) {
    const toast = useToast();
    const [reply, setReply] = useState('');
    const [sending, setSending] = useState(false);
    const open = OPEN.includes(lead.status);
    const [statusText, statusClass] = STATUS[lead.status] || [lead.status, 'badge-muted'];

    const sendReply = async (e) => {
        e.preventDefault();
        if (reply.trim().length < 2) return;
        setSending(true);
        try {
            const r = await api.post(`/dealer/leads/${lead.id}/respond`, { message: reply.trim() });
            setReply('');
            onUpdated(r.data.lead, 'Reply sent to the buyer');
        } catch (ex) {
            toast.error(ex.response?.data?.error || 'Your reply could not be sent.');
        } finally {
            setSending(false);
        }
    };

    return (
        <article className={`enquiry-card${focused ? ' is-focused' : ''}`} id={`lead-${lead.id}`} aria-label={`Lead from ${lead.buyer.name}`}>
            <header className="enquiry-head">
                <div>
                    <Link to={`/cars/${lead.car.slug}`} className="enquiry-car">{lead.car.brand} {lead.car.model} {lead.car.variant_name}</Link>
                    <div className="enquiry-meta">Received {formatDate(lead.created_at)} · {lead.enquiry_type === 'contact' ? 'Message' : 'Quotation request'}</div>
                </div>
                <span className={`badge ${statusClass}`}>{statusText}</span>
            </header>

            <div className="buyer-contact">
                <strong>{lead.buyer.name}</strong>
                <a href={`mailto:${lead.buyer.email}`}><FaEnvelope aria-hidden="true" /> {lead.buyer.email}</a>
                {lead.buyer.phone && <a href={`tel:${lead.buyer.phone}`}><FaPhone aria-hidden="true" /> {lead.buyer.phone}</a>}
                {lead.buyer.city && <span><FaMapMarkerAlt aria-hidden="true" /> {lead.buyer.city}</span>}
            </div>

            {lead.message && <p className="enquiry-msg"><span>Buyer wrote</span>{lead.message}</p>}
            {lead.dealer_response && <p className="enquiry-msg reply"><span>Your reply · {formatDate(lead.responded_at)}</span>{lead.dealer_response}</p>}
            {lead.quotation && (
                <div className="quote-box">
                    <div className="quote-head"><span>Quotation {lead.quotation.number}</span><strong className="num">{formatPKR(lead.quotation.total_cost)}</strong></div>
                    <div className="quote-meta">Valid until {formatDate(lead.quotation.valid_until)}</div>
                </div>
            )}

            {open && !readOnly && (
                <>
                    <form className="reply-form" onSubmit={sendReply}>
                        <label className="visually-hidden" htmlFor={`reply-${lead.id}`}>Reply to {lead.buyer.name}</label>
                        <textarea id={`reply-${lead.id}`} className="form-textarea short" maxLength={2000} value={reply} onChange={(e) => setReply(e.target.value)}
                            placeholder={lead.dealer_response ? 'Send an updated reply…' : 'Reply to the buyer…'} />
                        <button type="submit" className="btn btn-primary btn-sm" disabled={sending || reply.trim().length < 2}>{sending ? 'Sending…' : 'Send reply'}</button>
                    </form>
                    <div className="enquiry-actions">
                        <button type="button" className="btn btn-outline btn-sm" onClick={() => onQuote(lead)}>{lead.quotation ? 'Send revised quotation' : 'Send quotation'}</button>
                        <span className="row-actions">
                            <button type="button" className="btn btn-ghost btn-sm" onClick={() => onClose(lead, 'closed_won')}>Mark sold</button>
                            <button type="button" className="btn btn-ghost btn-sm" onClick={() => onClose(lead, 'closed_lost')}>Mark lost</button>
                        </span>
                    </div>
                </>
            )}
        </article>
    );
}

function DealerLeads() {
    const { dealer } = useDealer();
    const toast = useToast();
    const [params, setParams] = useSearchParams();
    const tab = TABS.some(([k]) => k === params.get('status')) ? params.get('status') : 'open';
    const focus = Number(params.get('focus')) || null;
    const [leads, setLeads] = useState(null);
    const [quoting, setQuoting] = useState(null);
    const [closing, setClosing] = useState(null);
    const readOnly = dealer.verification_status === 'suspended';

    const load = useCallback(() => {
        setLeads(null);
        api.get('/dealer/leads', { params: { status: tab } }).then((r) => setLeads(r.data.leads)).catch(() => setLeads([]));
    }, [tab]);
    useEffect(() => { load(); }, [load]);
    useEffect(() => {
        if (focus && leads) document.getElementById(`lead-${focus}`)?.scrollIntoView({ block: 'center' });
    }, [focus, leads]);

    const replaceLead = (lead, msg) => {
        setLeads((list) => list.map((l) => (l.id === lead.id ? lead : l)));
        if (msg) toast.success(msg);
    };
    const doClose = async () => {
        try {
            const r = await api.post(`/dealer/leads/${closing.lead.id}/status`, { status: closing.status });
            replaceLead(r.data.lead, closing.status === 'closed_won' ? 'Marked as sold' : 'Marked as lost');
        } catch (ex) {
            toast.error(ex.response?.data?.error || 'The lead could not be updated.');
        } finally {
            setClosing(null);
        }
    };
    const shown = useMemo(() => leads || [], [leads]);

    return (
        <DealerLayout title="Leads" subtitle="Buyers who asked about your offers. Their contact details are shared because they wrote to you.">
            <div className="tabs" role="tablist" aria-label="Filter leads">
                {TABS.map(([key, label]) => (
                    <button key={key} type="button" role="tab" aria-selected={tab === key} className={`tab${tab === key ? ' active' : ''}`}
                        onClick={() => setParams(key === 'open' ? {} : { status: key })}>{label}</button>
                ))}
            </div>
            {leads === null ? <div className="skeleton" style={{ height: 200 }} />
                : shown.length === 0 ? (
                    <div className="empty-state"><h3>No leads here</h3><p>{tab === 'open' ? 'When buyers request a quotation, they’ll appear here.' : 'Nothing matches this filter.'}</p></div>
                ) : (
                    <div className="enquiry-list">
                        {shown.map((l) => (
                            <LeadCard key={l.id} lead={l} readOnly={readOnly} focused={l.id === focus} onUpdated={replaceLead}
                                onQuote={setQuoting} onClose={(lead, status) => setClosing({ lead, status })} />
                        ))}
                    </div>
                )}

            {quoting && (
                <Modal title={`Quotation for ${quoting.buyer.name}`} onClose={() => setQuoting(null)} wide>
                    <p className="modal-summary"><span>{quoting.car.brand} {quoting.car.model} {quoting.car.variant_name} ({quoting.car.model_year})</span></p>
                    <QuotationForm lead={quoting} onCancel={() => setQuoting(null)} onDone={(lead, msg) => { setQuoting(null); replaceLead(lead, msg); }} />
                </Modal>
            )}
            {closing && (
                <Modal title={closing.status === 'closed_won' ? 'Mark this lead as sold?' : 'Mark this lead as lost?'} onClose={() => setClosing(null)} role="alertdialog">
                    <p className="section-subtitle" style={{ marginTop: 0, marginBottom: '1.25rem' }}>
                        The enquiry from {closing.lead.buyer.name} will be closed and can’t be reopened. {closing.status === 'closed_won' ? 'It counts towards your lead conversion.' : ''}
                    </p>
                    <div className="modal-actions">
                        <button type="button" className="btn btn-outline" onClick={() => setClosing(null)} autoFocus>Cancel</button>
                        <button type="button" className="btn btn-primary" onClick={doClose}>{closing.status === 'closed_won' ? 'Mark sold' : 'Mark lost'}</button>
                    </div>
                </Modal>
            )}
        </DealerLayout>
    );
}

export default DealerLeads;
