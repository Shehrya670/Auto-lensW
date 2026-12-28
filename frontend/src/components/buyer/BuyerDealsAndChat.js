import React, { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
    FaCalendarCheck, FaComments, FaExclamationTriangle, FaFileSignature,
    FaHandshake, FaLock, FaPaperPlane, FaPhoneAlt, FaShieldAlt,
} from 'react-icons/fa';
import api from '../../api';
import { formatPKR } from '../../lib/format';
import AntiScamBanner from '../showroom/AntiScamBanner';
import TransferChecklistPanel from '../deals/TransferChecklistPanel';

const QUICK_CHIPS = [
    'Is the original file and smart card available?',
    'Is the price slightly negotiable?',
    'Any repainted panels or major accidents?',
    'Can I inspect the car this weekend?',
];

/**
 * Unified v2.0 Messages, Offers, Bookings & Closing Checklist Hub
 * (/buyer/messages, /buyer/deals, /dealer/messages)
 */
function BuyerDealsAndChat({ initialTab = 'messages' }) {
    const [searchParams, setSearchParams] = useSearchParams();
    const tabParam = searchParams.get('tab');
    const [tab, setTab] = useState(tabParam || initialTab);

    const [threads, setThreads] = useState([]);
    const [activeThreadId, setActiveThreadId] = useState(null);
    const [activeThread, setActiveThread] = useState(null);
    const [messages, setMessages] = useState([]);
    const [draft, setDraft] = useState('');
    const [scamAlert, setScamAlert] = useState(null);

    const [offers, setOffers] = useState([]);
    const [counterDrafts, setCounterDrafts] = useState({});
    const [expandedChecklist, setExpandedChecklist] = useState(null);

    const [bookings, setBookings] = useState([]);
    const [feedback, setFeedback] = useState('');
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(true);

    const loadAll = useCallback(async () => {
        setLoading(true);
        setError('');
        try {
            const [tRes, oRes, bRes] = await Promise.all([
                api.get('/chat/threads'),
                api.get('/offers/mine'),
                api.get('/bookings/mine'),
            ]);
            const tList = tRes.data?.threads || [];
            setThreads(tList);
            setOffers(oRes.data?.offers || []);
            setBookings(bRes.data?.bookings || []);
            const requestedThread = Number(searchParams.get('thread'));
            if (requestedThread && tList.some((t) => Number(t.id) === requestedThread)) {
                setActiveThreadId(requestedThread);
            } else if (!activeThreadId && tList.length > 0) {
                setActiveThreadId(tList[0].id);
            }
        } catch (err) {
            setError(err.response?.data?.error || 'Could not load your messages and deals.');
        } finally {
            setLoading(false);
        }
    }, [searchParams, activeThreadId]);

    useEffect(() => {
        loadAll();
    }, []); // eslint-disable-line react-hooks/exhaustive-deps

    useEffect(() => {
        if (!activeThreadId) return undefined;
        let alive = true;
        api.get(`/chat/threads/${activeThreadId}/messages`)
            .then((res) => {
                if (!alive) return;
                setActiveThread(res.data?.thread || null);
                setMessages(res.data?.messages || []);
            })
            .catch(() => {});
        return () => { alive = false; };
    }, [activeThreadId]);

    const switchTab = (next) => {
        setTab(next);
        setFeedback('');
        setError('');
        const params = new URLSearchParams(searchParams);
        params.set('tab', next);
        setSearchParams(params, { replace: true });
    };

    const sendMessage = async (textOverride) => {
        const body = (textOverride !== undefined ? textOverride : draft).trim();
        if (!body || !activeThreadId) return;
        setError('');
        setScamAlert(null);
        try {
            const res = await api.post(`/chat/threads/${activeThreadId}/messages`, { body });
            setMessages((prev) => [...prev, res.data.message]);
            setDraft('');
            if (res.data?.scam_warning) setScamAlert(res.data.scam_warning);
        } catch (err) {
            setError(err.response?.data?.error || 'Could not send message.');
        }
    };

    const approvePhoneReveal = async () => {
        if (!activeThreadId) return;
        try {
            await api.post(`/chat/threads/${activeThreadId}/approve-phone`);
            setActiveThread((prev) => (prev ? { ...prev, phone_reveal_approved: true, phone_hidden_by_privacy: false } : prev));
            setFeedback('Phone number revealed to this buyer.');
        } catch (err) {
            setError(err.response?.data?.error || 'Could not approve phone reveal.');
        }
    };

    const respondOffer = async (offerId, action) => {
        setError('');
        setFeedback('');
        const payload = { action };
        if (action === 'counter') {
            payload.counter_price = Number(counterDrafts[offerId]);
            if (!payload.counter_price) {
                setError('Enter a counter-offer price in PKR first.');
                return;
            }
        }
        try {
            const res = await api.post(`/offers/${offerId}/respond`, payload);
            setFeedback(action === 'accept'
                ? 'Offer accepted! Your Pakistan Biometric Transfer Checklist is now ready.'
                : `Offer updated (${res.data?.offer?.status || action}).`);
            if (action === 'accept') setExpandedChecklist(offerId);
            await loadAll();
        } catch (err) {
            setError(err.response?.data?.error || 'Could not update offer.');
        }
    };

    const updateBooking = async (bookingId, status) => {
        setError('');
        setFeedback('');
        try {
            await api.patch(`/bookings/${bookingId}/status`, { status });
            setFeedback(`Booking marked as ${status}.`);
            await loadAll();
        } catch (err) {
            setError(err.response?.data?.error || 'Could not update booking.');
        }
    };

    const triggerEscrowStub = async (offer) => {
        setError('');
        setFeedback('');
        try {
            const agreed = offer.counter_price || offer.offered_price;
            const res = await api.post('/stubs/escrow', { vehicle_id: offer.vehicle_id, amount_pkr: agreed });
            setFeedback(res.data?.note || 'Phase 2 escrow stub saved.');
        } catch (err) {
            setError(err.response?.data?.error || 'Could not start escrow stub.');
        }
    };

    const triggerAgreementStub = async (offer) => {
        setError('');
        setFeedback('');
        try {
            const agreed = offer.counter_price || offer.offered_price;
            const res = await api.post('/stubs/sale-agreement', { vehicle_id: offer.vehicle_id, agreed_price_pkr: agreed });
            setFeedback(`${res.data?.note || 'Draft sale agreement created.'} (Ref #${res.data?.agreement?.id})`);
        } catch (err) {
            setError(err.response?.data?.error || 'Could not create sale agreement stub.');
        }
    };

    const downloadDealSummaryPdf = async (offerId) => {
        setError('');
        try {
            const res = await api.get(`/offers/${offerId}/summary.pdf`, { responseType: 'blob' });
            const url = URL.createObjectURL(new Blob([res.data], { type: 'application/pdf' }));
            const a = document.createElement('a');
            a.href = url;
            a.download = `AutoLens-Deal-Summary-${offerId}.pdf`;
            a.click();
            setTimeout(() => URL.revokeObjectURL(url), 2000);
        } catch (err) {
            setError(err.response?.data?.error || 'Could not download Deal Summary PDF.');
        }
    };

    const currentThreadSummary = threads.find((t) => Number(t.id) === Number(activeThreadId));

    return (
        <div className="capture-page">
            <div className="capture-header">
                <div>
                    <span className="eyebrow"><FaShieldAlt aria-hidden="true" /> Privacy-First Deal Desk</span>
                    <h1>Messages, Offers &amp; Bookings</h1>
                    <p className="capture-subtitle">
                        Negotiate safely without exposing your phone number, schedule showroom visits, and complete Pakistan biometric transfer steps.
                    </p>
                </div>
            </div>

            <div className="view-mode-bar" role="tablist" aria-label="Deal desk tabs" style={{ marginBottom: '1rem' }}>
                <button type="button" role="tab" aria-selected={tab === 'messages'} className={`view-mode-tab${tab === 'messages' ? ' active' : ''}`} onClick={() => switchTab('messages')}>
                    <FaComments aria-hidden="true" /> Messages ({threads.length})
                </button>
                <button type="button" role="tab" aria-selected={tab === 'offers'} className={`view-mode-tab${tab === 'offers' ? ' active' : ''}`} onClick={() => switchTab('offers')}>
                    <FaHandshake aria-hidden="true" /> Offers &amp; Closing ({offers.length})
                </button>
                <button type="button" role="tab" aria-selected={tab === 'bookings'} className={`view-mode-tab${tab === 'bookings' ? ' active' : ''}`} onClick={() => switchTab('bookings')}>
                    <FaCalendarCheck aria-hidden="true" /> Test Drives &amp; Inspections ({bookings.length})
                </button>
            </div>

            <AntiScamBanner compact />
            {error && <div className="alert alert-error" role="alert" style={{ marginTop: '0.75rem' }}>{error}</div>}
            {feedback && <div className="alert alert-success" role="status" style={{ marginTop: '0.75rem' }}>{feedback}</div>}

            {loading ? (
                <div className="loading-center"><div className="spinner" role="status" aria-label="Loading deal desk" /></div>
            ) : tab === 'messages' ? (
                <div className="capture-card" style={{ marginTop: '1rem', display: 'grid', gridTemplateColumns: 'minmax(220px, 300px) 1fr', gap: '1rem' }}>
                    <div style={{ borderRight: '1px solid #e2e8e0', paddingRight: '0.75rem' }}>
                        <h3 style={{ marginTop: 0 }}>Conversations</h3>
                        {threads.length === 0 ? (
                            <p className="capture-hint">No conversations yet. Open any 3D car and click “In-App Chat”.</p>
                        ) : (
                            <div style={{ display: 'grid', gap: '0.5rem' }}>
                                {threads.map((t) => (
                                    <button
                                        key={t.id}
                                        type="button"
                                        className={`hotspot-chip${Number(activeThreadId) === Number(t.id) ? ' active' : ''}`}
                                        style={{ textAlign: 'left', padding: '0.65rem', borderRadius: '10px', display: 'grid', gap: '0.2rem' }}
                                        onClick={() => { setActiveThreadId(t.id); setScamAlert(null); }}
                                    >
                                        <strong>{t.vehicle_title}</strong>
                                        <span style={{ fontSize: '0.8rem', opacity: 0.85 }}>
                                            {t.my_role === 'buyer' ? t.seller_name : t.buyer_name} · {t.my_role}
                                            {t.unread_count > 0 ? ` · ${t.unread_count} new` : ''}
                                        </span>
                                    </button>
                                ))}
                            </div>
                        )}
                    </div>

                    <div>
                        {!activeThread ? (
                            <p className="capture-hint">Select a conversation to view messages.</p>
                        ) : (
                            <div style={{ display: 'grid', gap: '0.75rem' }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
                                    <div>
                                        <h3 style={{ margin: 0 }}>
                                            <Link to={`/car/${activeThread.vehicle_slug}`}>{activeThread.vehicle_title}</Link>
                                        </h3>
                                        {activeThread.phone_hidden_by_privacy ? (
                                            <span className="capture-hint"><FaLock aria-hidden="true" /> Seller phone protected by privacy mode</span>
                                        ) : activeThread.seller_phone ? (
                                            <span className="capture-hint"><FaPhoneAlt aria-hidden="true" /> Seller contact: {activeThread.seller_phone}</span>
                                        ) : null}
                                    </div>
                                    {currentThreadSummary?.my_role === 'seller' && activeThread.phone_privacy && !activeThread.phone_reveal_approved && (
                                        <button type="button" className="btn btn-outline btn-sm" onClick={approvePhoneReveal}>
                                            <FaPhoneAlt aria-hidden="true" /> Approve Phone Reveal
                                        </button>
                                    )}
                                </div>

                                {scamAlert && (
                                    <div className="alert alert-error" role="alert">
                                        <FaExclamationTriangle aria-hidden="true" /> {scamAlert.message || scamAlert}
                                    </div>
                                )}

                                <div style={{ maxHeight: '320px', overflowY: 'auto', display: 'grid', gap: '0.5rem', padding: '0.75rem', background: '#F7F8F4', borderRadius: '10px' }}>
                                    {messages.length === 0 ? (
                                        <p className="capture-hint">Start the conversation using a quick question below.</p>
                                    ) : messages.map((m) => (
                                        <div key={m.id} style={{ padding: '0.55rem 0.75rem', borderRadius: '10px', background: '#fff', border: '1px solid #e2e8e0' }}>
                                            <div style={{ fontSize: '0.75rem', color: '#4d6058', marginBottom: '0.2rem' }}>
                                                <strong>{m.sender_name}</strong>
                                            </div>
                                            <div>{m.body}</div>
                                            {m.scam_warning && (
                                                <div style={{ fontSize: '0.78rem', color: '#B42318', marginTop: '0.3rem' }}>
                                                    <FaExclamationTriangle aria-hidden="true" /> Caution: advance token payment keyword detected.
                                                </div>
                                            )}
                                        </div>
                                    ))}
                                </div>

                                <div className="hotspot-chip-list">
                                    {QUICK_CHIPS.map((chip) => (
                                        <button key={chip} type="button" className="hotspot-chip" onClick={() => sendMessage(chip)}>
                                            {chip}
                                        </button>
                                    ))}
                                </div>

                                <form
                                    onSubmit={(e) => { e.preventDefault(); sendMessage(); }}
                                    style={{ display: 'flex', gap: '0.5rem' }}
                                >
                                    <input
                                        value={draft}
                                        onChange={(e) => setDraft(e.target.value)}
                                        placeholder="Type a message (avoid sharing bank or EasyPaisa advance details)…"
                                        style={{ flex: 1 }}
                                    />
                                    <button type="submit" className="btn btn-primary btn-sm">
                                        <FaPaperPlane aria-hidden="true" /> Send
                                    </button>
                                </form>
                            </div>
                        )}
                    </div>
                </div>
            ) : tab === 'offers' ? (
                <div style={{ display: 'grid', gap: '0.85rem', marginTop: '1rem' }}>
                    {offers.length === 0 ? (
                        <div className="empty-state compact">
                            <h3>No offers yet</h3>
                            <p>Submit a structured offer from any negotiable 3D vehicle listing.</p>
                            <Link to="/cars" className="btn btn-primary btn-sm">Browse 3D Marketplace</Link>
                        </div>
                    ) : offers.map((o) => (
                        <article key={o.id} className="capture-card">
                            <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
                                <div>
                                    <Link to={`/car/${o.vehicle_slug}`}><strong>{o.vehicle_title}</strong></Link>
                                    <div className="capture-hint">
                                        Role: {o.my_role} · Asking {formatPKR(o.asking_price)} · Offer <strong>{formatPKR(o.offered_price)}</strong>
                                        {o.counter_price ? ` · Counter ${formatPKR(o.counter_price)}` : ''}
                                    </div>
                                    {o.exchange_note && <div className="capture-hint">Trade-in note: {o.exchange_note}</div>}
                                    {o.message && <p style={{ margin: '0.35rem 0 0', fontSize: '0.9rem' }}>{o.message}</p>}
                                </div>
                                <span className={`badge ${o.status === 'accepted' ? 'badge-pistachio' : o.status === 'declined' ? 'badge-danger' : 'badge-tint'}`}>
                                    {o.status.toUpperCase()}
                                </span>
                            </div>

                            <div className="capture-controls-row" style={{ marginTop: '0.75rem', flexWrap: 'wrap' }}>
                                {o.my_role === 'seller' && o.status === 'pending' && (
                                    <>
                                        <button type="button" className="btn btn-primary btn-sm" onClick={() => respondOffer(o.id, 'accept')}>Accept</button>
                                        <input
                                            type="number"
                                            placeholder="Counter PKR"
                                            value={counterDrafts[o.id] || ''}
                                            onChange={(e) => setCounterDrafts({ ...counterDrafts, [o.id]: e.target.value })}
                                            style={{ width: '140px' }}
                                        />
                                        <button type="button" className="btn btn-outline btn-sm" onClick={() => respondOffer(o.id, 'counter')}>Counter</button>
                                        <button type="button" className="btn btn-outline btn-sm" onClick={() => respondOffer(o.id, 'decline')}>Decline</button>
                                    </>
                                )}
                                {o.my_role === 'buyer' && o.status === 'countered' && (
                                    <button type="button" className="btn btn-primary btn-sm" onClick={() => respondOffer(o.id, 'accept')}>Accept Counter</button>
                                )}
                                {o.my_role === 'buyer' && ['pending', 'countered'].includes(o.status) && (
                                    <button type="button" className="btn btn-outline btn-sm" onClick={() => respondOffer(o.id, 'withdraw')}>Withdraw</button>
                                )}
                                {o.status === 'accepted' && (
                                    <>
                                        <button type="button" className="btn btn-primary btn-sm" onClick={() => setExpandedChecklist(expandedChecklist === o.id ? null : o.id)}>
                                            {expandedChecklist === o.id ? 'Hide Transfer Checklist' : 'Open Transfer Checklist'}
                                        </button>
                                        <button type="button" className="btn btn-outline btn-sm" onClick={() => downloadDealSummaryPdf(o.id)}>
                                            <FaFileSignature aria-hidden="true" /> Deal Summary PDF
                                        </button>
                                        <button type="button" className="btn btn-outline btn-sm" onClick={() => triggerEscrowStub(o)}>
                                            Safe-Pay Escrow (Phase 2 Stub)
                                        </button>
                                        <button type="button" className="btn btn-outline btn-sm" onClick={() => triggerAgreementStub(o)}>
                                            <FaFileSignature aria-hidden="true" /> Draft Sale Agreement (Stub)
                                        </button>
                                    </>
                                )}
                            </div>

                            {(expandedChecklist === o.id || o.has_checklist) && o.status === 'accepted' && expandedChecklist === o.id && (
                                <TransferChecklistPanel offerId={o.id} />
                            )}
                        </article>
                    ))}
                </div>
            ) : (
                <div style={{ display: 'grid', gap: '0.85rem', marginTop: '1rem' }}>
                    {bookings.length === 0 ? (
                        <div className="empty-state compact">
                            <h3>No test-drive or inspection bookings yet</h3>
                            <p>Book a showroom visit or doorstep inspection directly from any 3D car page.</p>
                        </div>
                    ) : bookings.map((b) => (
                        <article key={b.id} className="capture-card">
                            <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
                                <div>
                                    <Link to={`/car/${b.vehicle_slug}`}><strong>{b.vehicle_title}</strong></Link>
                                    <div className="capture-hint">
                                        {b.booking_type.replace(/_/g, ' ')} · {b.meeting_mode.replace(/_/g, ' ')} · {String(b.preferred_date).slice(0, 10)} ({b.preferred_slot})
                                    </div>
                                    {b.location_note && <div className="capture-hint">Location: {b.location_note}</div>}
                                </div>
                                <span className={`badge ${b.status === 'confirmed' || b.status === 'completed' ? 'badge-pistachio' : b.status === 'cancelled' ? 'badge-danger' : 'badge-tint'}`}>
                                    {b.status.toUpperCase()}
                                </span>
                            </div>
                            <div className="capture-controls-row" style={{ marginTop: '0.65rem' }}>
                                {b.my_role === 'seller' && b.status === 'requested' && (
                                    <button type="button" className="btn btn-primary btn-sm" onClick={() => updateBooking(b.id, 'confirmed')}>Confirm Slot</button>
                                )}
                                {b.my_role === 'seller' && b.status === 'confirmed' && (
                                    <button type="button" className="btn btn-primary btn-sm" onClick={() => updateBooking(b.id, 'completed')}>Mark Completed</button>
                                )}
                                {['requested', 'confirmed'].includes(b.status) && (
                                    <button type="button" className="btn btn-outline btn-sm" onClick={() => updateBooking(b.id, 'cancelled')}>Cancel</button>
                                )}
                            </div>
                        </article>
                    ))}
                </div>
            )}
        </div>
    );
}

export default BuyerDealsAndChat;
