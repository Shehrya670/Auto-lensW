import React, { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import api from '../../api';
import { useToast } from '../Toast';
import BuyerLayout from './BuyerLayout';
import EnquiryCard from './EnquiryCard';
import { OPEN_STATUSES } from './enquiryStatus';

const TABS = [
    ['all', 'All', () => true],
    ['open', 'Open', (e) => OPEN_STATUSES.includes(e.status)],
    ['quoted', 'Quotations', (e) => !!e.quotation],
    ['closed', 'Closed', (e) => !OPEN_STATUSES.includes(e.status)],
];

function Enquiries() {
    const [params, setParams] = useSearchParams();
    const tab = TABS.some(([k]) => k === params.get('status')) ? params.get('status') : 'all';
    const [enquiries, setEnquiries] = useState(null);
    const [error, setError] = useState(false);
    const [confirming, setConfirming] = useState(null);
    const [busy, setBusy] = useState(false);
    const toast = useToast();

    useEffect(() => {
        api.get('/enquiries/mine').then((r) => setEnquiries(r.data.enquiries || [])).catch(() => { setEnquiries([]); setError(true); });
    }, []);

    const counts = useMemo(() => Object.fromEntries(TABS.map(([k, , f]) => [k, (enquiries || []).filter(f).length])), [enquiries]);
    const shown = (enquiries || []).filter(TABS.find(([k]) => k === tab)[2]);

    const cancel = async () => {
        setBusy(true);
        try {
            const r = await api.patch(`/enquiries/${confirming.id}/cancel`);
            setEnquiries((list) => list.map((e) => (e.id === confirming.id ? { ...e, ...r.data.enquiry } : e)));
            toast.success('Enquiry withdrawn. The dealer has been told.');
        } catch (err) {
            toast.error(err.response?.data?.error || 'The enquiry could not be withdrawn.');
        } finally {
            setBusy(false);
            setConfirming(null);
        }
    };

    return (
        <BuyerLayout title="Enquiries & quotations" subtitle="Every request you sent, the dealer’s reply and any quotation.">
            <div className="tabs" role="tablist" aria-label="Filter enquiries">
                {TABS.map(([key, label]) => (
                    <button key={key} type="button" role="tab" aria-selected={tab === key}
                        className={`tab${tab === key ? ' active' : ''}`}
                        onClick={() => setParams(key === 'all' ? {} : { status: key })}>
                        {label}{enquiries ? <span className="tab-count">{counts[key]}</span> : null}
                    </button>
                ))}
            </div>

            {error && <div className="alert alert-error" role="alert">Your enquiries couldn’t be loaded. Please refresh.</div>}

            {enquiries === null ? (
                <div className="enquiry-list">{[0, 1].map((i) => <div key={i} className="skeleton" style={{ height: 140 }} />)}</div>
            ) : shown.length === 0 ? (
                <div className="empty-state">
                    <h3>{tab === 'all' ? 'No enquiries yet' : 'Nothing here'}</h3>
                    <p>{tab === 'all' ? 'Compare dealer offers for a car and request a quotation — it will appear here.' : 'No enquiries match this filter.'}</p>
                    {tab === 'all' && <Link to="/cars" className="btn btn-primary">Browse new cars</Link>}
                </div>
            ) : (
                <div className="enquiry-list">{shown.map((e) => <EnquiryCard key={e.id} enquiry={e} onCancel={setConfirming} />)}</div>
            )}

            {confirming && (
                <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) setConfirming(null); }}>
                    <div className="modal" role="alertdialog" aria-modal="true" aria-labelledby="cancel-title" aria-describedby="cancel-desc">
                        <div className="modal-head"><h3 id="cancel-title">Withdraw this enquiry?</h3></div>
                        <p id="cancel-desc" className="section-subtitle" style={{ marginTop: 0, marginBottom: '1.25rem' }}>
                            {confirming.dealer.name} will be told you’re no longer interested in this {confirming.car.model} {confirming.car.variant_name}. This can’t be undone.
                        </p>
                        <div className="modal-actions">
                            <button type="button" className="btn btn-outline" onClick={() => setConfirming(null)} disabled={busy} autoFocus>Keep enquiry</button>
                            <button type="button" className="btn btn-danger" onClick={cancel} disabled={busy}>{busy ? 'Withdrawing…' : 'Withdraw'}</button>
                        </div>
                    </div>
                </div>
            )}
        </BuyerLayout>
    );
}

export default Enquiries;
