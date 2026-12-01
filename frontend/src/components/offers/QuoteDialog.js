import React, { useEffect, useRef, useState } from 'react';
import { FaCheckCircle, FaTimes } from 'react-icons/fa';
import api from '../../api';
import { formatPKR } from '../../lib/format';

const COPY = {
    quotation: {
        title: 'Request a quotation',
        placeholder: 'e.g. Please confirm the final on-road price and earliest delivery date for a white car.',
        submit: 'Send request',
    },
    contact: {
        title: 'Contact dealer',
        placeholder: 'Write your question for the dealer.',
        submit: 'Send message',
    },
};

/** Modal that sends POST /api/enquiries for one offer. */
function QuoteDialog({ offer, type, carTitle, onClose }) {
    const [message, setMessage] = useState('');
    const [state, setState] = useState('idle'); // idle | sending | sent
    const [error, setError] = useState('');
    const textRef = useRef(null);
    const copy = COPY[type] || COPY.quotation;

    useEffect(() => {
        textRef.current?.focus();
        const onKey = (e) => { if (e.key === 'Escape') onClose(); };
        document.addEventListener('keydown', onKey);
        document.body.style.overflow = 'hidden';
        return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = ''; };
    }, [onClose]);

    const submit = async (e) => {
        e.preventDefault();
        if (type === 'contact' && !message.trim()) { setError('Please write a message for the dealer.'); return; }
        setState('sending'); setError('');
        try {
            await api.post('/enquiries', { offer_id: offer.id, enquiry_type: type, message: message.trim() || undefined });
            setState('sent');
        } catch (err) {
            const status = err.response?.status;
            setError(status === 409 ? 'You already have an open request for this offer. The dealer will reply to that one.'
                : status === 404 ? 'This offer has just expired or been withdrawn. Please choose another offer.'
                    : status === 429 ? 'Too many requests. Please try again later.'
                        : err.response?.data?.errors?.[0]?.message || 'Your request could not be sent. Please try again.');
            setState('idle');
        }
    };

    return (
        <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
            <div className="modal" role="dialog" aria-modal="true" aria-labelledby="quote-title">
                <header className="modal-head">
                    <h3 id="quote-title">{copy.title}</h3>
                    <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}><FaTimes aria-hidden="true" /></button>
                </header>

                <div className="modal-summary">
                    <div><span className="k">Car</span><span>{carTitle}</span></div>
                    <div><span className="k">Dealer</span><span>{offer.dealer.name}</span></div>
                    <div><span className="k">Offer total</span><span className="num">{formatPKR(offer.cost.disclosed_total)}{offer.cost.is_complete ? '' : ' (some costs not provided)'}</span></div>
                </div>

                {state === 'sent' ? (
                    <div className="modal-success" role="status">
                        <FaCheckCircle aria-hidden="true" />
                        <h4>Request sent</h4>
                        <p>{offer.dealer.name} has been notified and will reply to your account.</p>
                        <button type="button" className="btn btn-primary" onClick={onClose}>Done</button>
                    </div>
                ) : (
                    <form onSubmit={submit} className="auth-form">
                        {error && <div className="alert alert-error" role="alert">{error}</div>}
                        <div className="form-group">
                            <label className="form-label" htmlFor="quote-message">
                                Message {type === 'quotation' ? '(optional)' : ''}
                            </label>
                            <textarea id="quote-message" ref={textRef} className="form-textarea" maxLength={1000}
                                value={message} onChange={(e) => setMessage(e.target.value)} placeholder={copy.placeholder} />
                            <span className="strength-text">{message.length}/1000</span>
                        </div>
                        <div className="modal-actions">
                            <button type="button" className="btn btn-outline" onClick={onClose}>Cancel</button>
                            <button type="submit" className="btn btn-primary" disabled={state === 'sending'}>
                                {state === 'sending' ? 'Sending…' : copy.submit}
                            </button>
                        </div>
                    </form>
                )}
            </div>
        </div>
    );
}

export default QuoteDialog;
