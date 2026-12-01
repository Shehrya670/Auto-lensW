import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { FaPlus } from 'react-icons/fa';
import api from '../../api';
import { useDealer } from '../../context/DealerContext';
import { useToast } from '../Toast';
import DealerLayout from './DealerLayout';
import OfferForm from './OfferForm';
import Modal from '../ui/Modal';
import { formatPKR, formatDays, availabilityLabel } from '../../lib/format';
import { formatDate } from '../buyer/enquiryStatus';

const TABS = [
    ['all', 'All', () => true],
    ['live', 'Live', (o) => o.is_live],
    ['draft', 'Drafts', (o) => o.status === 'draft'],
    ['paused', 'Paused', (o) => o.status === 'paused'],
    ['ended', 'Expired', (o) => o.status === 'expired' || o.status === 'suspended' || (o.status === 'published' && !o.is_live)],
];
const STATUS_BADGE = {
    published: ['Live', 'badge-accent'], draft: ['Draft', 'badge-demo'], paused: ['Paused', 'badge-muted'],
    expired: ['Expired', 'badge-muted'], suspended: ['Suspended by DriveDeal', 'badge-solid'],
};
const COST_KEYS = ['discount_amount', 'additional_charges', 'insurance_cost', 'registration_cost', 'other_costs'];

const disclosed = (o) => o.base_price - (o.discount_amount || 0) + (o.additional_charges || 0) + (o.insurance_cost || 0) + (o.registration_cost || 0) + (o.other_costs || 0);
const missingCount = (o) => COST_KEYS.filter((k) => o[k] === null).length;

function DealerOffers() {
    const { dealer } = useDealer();
    const toast = useToast();
    const [params, setParams] = useSearchParams();
    const [data, setData] = useState(null);
    const [inventory, setInventory] = useState([]);
    const [editing, setEditing] = useState(params.get('new') ? 'new' : null);
    const [confirm, setConfirm] = useState(null); // { offer, action }
    const tab = TABS.some(([k]) => k === params.get('tab')) ? params.get('tab') : 'all';
    const readOnly = dealer.verification_status === 'suspended';

    const load = useCallback(() => api.get('/dealer/offers').then((r) => setData(r.data)).catch(() => setData({ offers: [], can_publish: false, error: true })), []);
    useEffect(() => { load(); api.get('/dealer/inventory').then((r) => setInventory(r.data.inventory)).catch(() => {}); }, [load]);

    const counts = useMemo(() => Object.fromEntries(TABS.map(([k, , f]) => [k, (data?.offers || []).filter(f).length])), [data]);
    const shown = (data?.offers || []).filter(TABS.find(([k]) => k === tab)[2]);

    const closeForm = () => { setEditing(null); if (params.get('new')) { params.delete('new'); setParams(params, { replace: true }); } };
    const saved = (offer, status) => {
        closeForm();
        toast.success(status === 'published' ? 'Offer is live for buyers' : 'Offer saved');
        load();
    };

    const runAction = async () => {
        const { offer, action } = confirm;
        try {
            if (action === 'delete') await api.delete(`/dealer/offers/${offer.id}`);
            else await api.post(`/dealer/offers/${offer.id}/status`, { status: action });
            toast.success({ published: 'Offer published', paused: 'Offer paused — hidden from buyers', expired: 'Offer ended', delete: 'Draft deleted' }[action]);
            load();
        } catch (ex) {
            toast.error(ex.response?.data?.error || 'The offer could not be updated.');
        } finally {
            setConfirm(null);
        }
    };
    // Every status change is confirmed first: publishing, pausing and ending all change what buyers see.
    const quick = (offer, action) => setConfirm({ offer, action });

    return (
        <DealerLayout title="Offers" subtitle="Each offer is one price for one exact variant. Buyers compare it with every other dealer’s offer."
            actions={!readOnly && <button type="button" className="btn btn-primary" onClick={() => setEditing('new')}><FaPlus aria-hidden="true" /> New offer</button>}>

            <div className="tabs" role="tablist" aria-label="Filter offers">
                {TABS.map(([key, label]) => (
                    <button key={key} type="button" role="tab" aria-selected={tab === key} className={`tab${tab === key ? ' active' : ''}`}
                        onClick={() => setParams(key === 'all' ? {} : { tab: key })}>
                        {label}{data ? <span className="tab-count">{counts[key]}</span> : null}
                    </button>
                ))}
            </div>

            {data?.error && <div className="alert alert-error" role="alert">Your offers couldn’t be loaded. Please refresh.</div>}
            {data === null ? <div className="skeleton" style={{ height: 220 }} />
                : shown.length === 0 ? (
                    <div className="empty-state">
                        <h3>{tab === 'all' ? 'No offers yet' : 'No offers here'}</h3>
                        <p>{tab === 'all' ? 'Create an offer with your full price breakdown so buyers can compare it.' : 'No offers match this filter.'}</p>
                        {tab === 'all' && !readOnly && <button type="button" className="btn btn-primary" onClick={() => setEditing('new')}>Create your first offer</button>}
                    </div>
                ) : (
                    <div className="manage-list">
                        {shown.map((o) => {
                            const [badgeText, badgeClass] = o.status === 'published' && !o.is_live ? ['Expired', 'badge-muted'] : STATUS_BADGE[o.status];
                            const missing = missingCount(o);
                            return (
                                <article key={o.id} className="manage-card" aria-label={`${o.model_name} ${o.variant_name} offer`}>
                                    <div className="manage-main">
                                        <div>
                                            <div className="variant-kicker">{o.brand_name} · {o.model_name} · {o.model_year}</div>
                                            <h3 className="manage-title"><Link to={`/cars/${o.variant_slug}`}>{o.variant_name}</Link></h3>
                                            <div className="offer-badges">
                                                <span className={`badge ${badgeClass}`}>{badgeText}</span>
                                                <span className="badge badge-muted">{o.city}</span>
                                                {o.verification_status === 'verified' && <span className="badge badge-solid">Checked by DriveDeal</span>}
                                                {o.verification_status === 'flagged' && <span className="badge badge-demo">Flagged for review</span>}
                                            </div>
                                        </div>
                                        <div className="offer-metric"><span className="k">Disclosed total</span><span className="v num">{formatPKR(disclosed(o))}</span>
                                            {missing > 0 && <small className="total-note">{missing} cost{missing === 1 ? '' : 's'} not provided</small>}</div>
                                        <div className="offer-metric"><span className="k">Deal Score</span>
                                            <span className="v">{o.deal_score ? <><span className="score-pill">{Math.round(o.deal_score.total)}<small>/100</small></span> <small className="total-note">#{o.deal_score.rank} of {o.deal_score.of} for this car</small></> : <small className="total-note">Shown when live</small>}</span></div>
                                        <div className="offer-metric"><span className="k">Stock · delivery</span><span className="v">{availabilityLabel(o.availability_status)} · {formatDays(o.delivery_estimate_days)}</span></div>
                                        <div className="offer-metric"><span className="k">Views · enquiries</span><span className="v num">{o.view_count} · {o.enquiry_count}</span></div>
                                        <div className="offer-metric"><span className="k">Valid until</span><span className="v">{formatDate(o.offer_expiry)}</span></div>
                                    </div>
                                    {o.deal_score && o.deal_score.rank > 1 && o.deal_score.missing_data?.length > 0 && (
                                        <p className="manage-tip">
                                            Tip: {o.deal_score.missing_data.length} detail{o.deal_score.missing_data.length === 1 ? ' is' : 's are'} missing
                                            ({o.deal_score.missing_data.map((m) => m.split(' not ')[0].toLowerCase()).join(', ')}).
                                            Missing details count against an offer’s Deal Score — adding them could improve your rank.
                                        </p>
                                    )}
                                    {!readOnly && o.status !== 'suspended' && o.status !== 'expired' && (
                                        <div className="manage-actions">
                                            <button type="button" className="btn btn-outline btn-sm" onClick={() => setEditing(o)}>Edit</button>
                                            {(o.status === 'draft' || o.status === 'paused') && (
                                                <button type="button" className="btn btn-primary btn-sm" disabled={!data.can_publish} title={data.can_publish ? undefined : data.publish_block_reason} onClick={() => quick(o, 'published')}>Publish</button>
                                            )}
                                            {o.status === 'published' && <button type="button" className="btn btn-outline btn-sm" onClick={() => quick(o, 'paused')}>Pause</button>}
                                            <button type="button" className="btn btn-ghost btn-sm danger-text" onClick={() => quick(o, o.status === 'draft' ? 'delete' : 'expired')}>
                                                {o.status === 'draft' ? 'Delete draft' : 'End offer'}
                                            </button>
                                        </div>
                                    )}
                                </article>
                            );
                        })}
                    </div>
                )}

            {editing && (
                <Modal title={editing === 'new' ? 'New offer' : 'Edit offer'} onClose={closeForm} wide>
                    <OfferForm offer={editing === 'new' ? null : editing} inventory={inventory} canPublish={!!data?.can_publish}
                        publishBlockReason={data?.publish_block_reason} onSaved={saved} onCancel={closeForm} />
                </Modal>
            )}
            {confirm && (
                <Modal title={{ published: 'Publish this offer?', paused: 'Pause this offer?', expired: 'End this offer?', delete: 'Delete this draft?' }[confirm.action]}
                    onClose={() => setConfirm(null)} role="alertdialog">
                    <p className="section-subtitle" style={{ marginTop: 0, marginBottom: '1.25rem' }}>
                        {{
                            published: 'Buyers will see this offer and it will be ranked against other dealers’ offers.',
                            paused: 'Buyers won’t see it until you publish it again. Existing enquiries are kept.',
                            expired: 'The offer is removed for good. Enquiries keep their history. This can’t be undone.',
                            delete: 'The draft will be deleted. This can’t be undone.',
                        }[confirm.action]}
                    </p>
                    <div className="modal-actions">
                        <button type="button" className="btn btn-outline" onClick={() => setConfirm(null)} autoFocus>Cancel</button>
                        <button type="button" className={`btn ${confirm.action === 'expired' || confirm.action === 'delete' ? 'btn-danger' : 'btn-primary'}`} onClick={runAction}>
                            {{ published: 'Publish', paused: 'Pause', expired: 'End offer', delete: 'Delete' }[confirm.action]}
                        </button>
                    </div>
                </Modal>
            )}
        </DealerLayout>
    );
}

export default DealerOffers;
