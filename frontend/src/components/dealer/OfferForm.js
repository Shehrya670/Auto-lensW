import React, { useMemo, useState } from 'react';
import { FaInfoCircle } from 'react-icons/fa';
import api from '../../api';
import { useDealer } from '../../context/DealerContext';
import VariantPicker from './VariantPicker';
import { formatPKR } from '../../lib/format';

const COSTS = [
    ['discount_amount', 'Discount', -1],
    ['additional_charges', 'Additional charges (freight, PDI)', 1],
    ['insurance_cost', 'Insurance (first year)', 1],
    ['registration_cost', 'Registration & token tax', 1],
    ['other_costs', 'Other costs', 1],
];
const MAX_DAYS = 90;
const isoDate = (d) => d.toISOString().slice(0, 10);
const toInput = (v) => (v === null || v === undefined ? '' : String(v));
const toNum = (v) => (v === '' ? null : Number(v));

function initialState(offer, dealer) {
    if (!offer) {
        return {
            variant_id: null, inventory_id: '', city: dealer.city, colour: '', base_price: '',
            discount_amount: '', additional_charges: '', insurance_cost: '', registration_cost: '', other_costs: '', other_costs_note: '',
            booking_amount: '', booking_refundable: '', payment_terms: '', refund_policy: '',
            availability_status: '', delivery_estimate_days: '', offer_expiry: isoDate(new Date(Date.now() + 14 * 864e5)),
        };
    }
    return {
        variant_id: offer.variant_id, inventory_id: toInput(offer.inventory_id), city: offer.city, colour: offer.colour || '',
        base_price: toInput(offer.base_price),
        ...Object.fromEntries(COSTS.map(([k]) => [k, toInput(offer[k])])),
        other_costs_note: offer.other_costs_note || '', booking_amount: toInput(offer.booking_amount),
        booking_refundable: offer.booking_refundable === null ? '' : String(offer.booking_refundable),
        payment_terms: offer.payment_terms || '', refund_policy: offer.refund_policy || '',
        availability_status: offer.availability_status || '', delivery_estimate_days: toInput(offer.delivery_estimate_days),
        offer_expiry: isoDate(new Date(offer.offer_expiry)),
    };
}

/** Create or edit an offer. Empty cost fields are sent as null = "not provided", never as 0. */
function OfferForm({ offer, inventory, canPublish, publishBlockReason, onSaved, onCancel }) {
    const { dealer } = useDealer();
    const [f, setF] = useState(() => initialState(offer, dealer));
    const [errors, setErrors] = useState({});
    const [saving, setSaving] = useState(null);
    const set = (k, v) => { setF((x) => ({ ...x, [k]: v })); setErrors((x) => ({ ...x, [k]: '', general: '' })); };
    const money = (k) => (e) => set(k, e.target.value.replace(/\D/g, ''));

    const stockLines = (inventory || []).filter((i) => i.variant_id === f.variant_id);
    const pickStock = (id) => {
        set('inventory_id', id);
        const line = stockLines.find((i) => String(i.id) === id);
        if (line) {
            const availability = ['sold', 'unavailable'].includes(line.availability_status) ? 'unavailable' : line.availability_status;
            setF((x) => ({ ...x, inventory_id: id, availability_status: availability, delivery_estimate_days: toInput(line.delivery_estimate_days), colour: x.colour || (line.colour !== 'Any' ? line.colour : '') }));
        }
    };

    const preview = useMemo(() => {
        const base = Number(f.base_price) || 0;
        let total = base;
        const missing = [];
        for (const [k, label, sign] of COSTS) {
            if (f[k] === '') missing.push(label.split(' (')[0]);
            else total += sign * Number(f[k]);
        }
        return { total, missing };
    }, [f]);

    const validate = () => {
        const e = {};
        if (!offer && !f.variant_id) e.variant_id = 'Choose the exact variant.';
        if (!f.base_price || Number(f.base_price) <= 0) e.base_price = 'Enter the base price.';
        if (f.discount_amount !== '' && Number(f.discount_amount) > Number(f.base_price)) e.discount_amount = 'Discount cannot exceed the base price.';
        if (f.booking_amount !== '' && Number(f.booking_amount) > Number(f.base_price)) e.booking_amount = 'Booking cannot exceed the base price.';
        if (f.delivery_estimate_days !== '' && Number(f.delivery_estimate_days) > 365) e.delivery_estimate_days = 'Use 0–365 days.';
        const exp = new Date(`${f.offer_expiry}T23:59:00`);
        if (Number.isNaN(exp.getTime()) || exp <= new Date()) e.offer_expiry = 'Choose a future date.';
        else if (exp > new Date(Date.now() + MAX_DAYS * 864e5)) e.offer_expiry = `Offers can run for at most ${MAX_DAYS} days.`;
        return e;
    };

    const submit = async (status) => {
        const e = validate();
        if (Object.keys(e).length) { setErrors(e); return; }
        const payload = {
            inventory_id: f.inventory_id === '' ? null : Number(f.inventory_id),
            city: f.city.trim(), colour: f.colour.trim() || null,
            base_price: Number(f.base_price),
            ...Object.fromEntries(COSTS.map(([k]) => [k, toNum(f[k])])),
            other_costs_note: f.other_costs_note.trim() || null,
            booking_amount: toNum(f.booking_amount),
            booking_refundable: f.booking_refundable === '' ? null : f.booking_refundable === 'true',
            payment_terms: f.payment_terms.trim() || null, refund_policy: f.refund_policy.trim() || null,
            availability_status: f.availability_status || null,
            delivery_estimate_days: toNum(f.delivery_estimate_days),
            offer_expiry: new Date(`${f.offer_expiry}T23:59:00`).toISOString(),
        };
        setSaving(status);
        try {
            let r;
            if (offer) {
                r = await api.put(`/dealer/offers/${offer.id}`, payload);
                if (status === 'published' && r.data.offer.status !== 'published') r = await api.post(`/dealer/offers/${offer.id}/status`, { status: 'published' });
            } else {
                r = await api.post('/dealer/offers', { ...payload, variant_id: f.variant_id, status });
            }
            onSaved(r.data.offer, status);
        } catch (ex) {
            const body = ex.response?.data;
            if (body?.errors) setErrors(Object.fromEntries(body.errors.map((x) => [x.field, x.message])));
            setErrors((x) => ({ ...x, general: body?.error || 'The offer could not be saved.' }));
        } finally {
            setSaving(null);
        }
    };

    const moneyField = (k, label, hint) => (
        <div className="form-group">
            <label className="form-label" htmlFor={`of-${k}`}>{label}</label>
            <input id={`of-${k}`} className={`form-input num${errors[k] ? ' error' : ''}`} inputMode="numeric" value={f[k]} onChange={money(k)}
                placeholder={hint || 'Not provided'} aria-invalid={!!errors[k]} />
            {errors[k] && <span className="error-text">{errors[k]}</span>}
        </div>
    );

    const minDate = isoDate(new Date(Date.now() + 864e5));
    const maxDate = isoDate(new Date(Date.now() + MAX_DAYS * 864e5));
    const publishLabel = offer?.status === 'published' ? 'Save changes' : 'Publish offer';

    return (
        <form className="auth-form offer-form" onSubmit={(e) => { e.preventDefault(); submit(offer?.status === 'published' ? 'published' : 'draft'); }} noValidate>
            {errors.general && <div className="alert alert-error" role="alert">{errors.general}</div>}

            {offer
                ? <p className="modal-summary"><span>{offer.brand_name} {offer.model_name} {offer.variant_name} ({offer.model_year})</span></p>
                : <VariantPicker value={f.variant_id} onChange={(id) => { set('variant_id', id); set('inventory_id', ''); }} error={errors.variant_id} idPrefix="of" />}

            <div className="form-grid cols-3">
                <div className="form-group">
                    <label className="form-label" htmlFor="of-stock">Linked stock (optional)</label>
                    <select id="of-stock" className="form-select" value={f.inventory_id} disabled={!f.variant_id || stockLines.length === 0} onChange={(e) => pickStock(e.target.value)}>
                        <option value="">{!f.variant_id ? 'Choose variant first' : stockLines.length ? 'Not linked' : 'No stock for this variant'}</option>
                        {stockLines.map((i) => <option key={i.id} value={i.id}>{i.colour} · {i.stock_quantity} units</option>)}
                    </select>
                </div>
                <div className="form-group">
                    <label className="form-label" htmlFor="of-city">City</label>
                    <input id="of-city" className="form-input" value={f.city} onChange={(e) => set('city', e.target.value)} maxLength={60} />
                </div>
                <div className="form-group">
                    <label className="form-label" htmlFor="of-colour">Colour (optional)</label>
                    <input id="of-colour" className="form-input" value={f.colour} onChange={(e) => set('colour', e.target.value)} maxLength={40} placeholder="Any" />
                </div>
            </div>

            <fieldset className="form-fieldset">
                <legend>Price — leave a field empty if you are not disclosing it</legend>
                <div className="form-grid cols-3">
                    {moneyField('base_price', 'Base price (PKR)', 'Required')}
                    {COSTS.map(([k, label]) => <React.Fragment key={k}>{moneyField(k, label)}</React.Fragment>)}
                </div>
                {f.other_costs !== '' && Number(f.other_costs) > 0 && (
                    <div className="form-group" style={{ marginTop: '0.75rem' }}>
                        <label className="form-label" htmlFor="of-note">What do other costs cover?</label>
                        <input id="of-note" className="form-input" value={f.other_costs_note} maxLength={200} onChange={(e) => set('other_costs_note', e.target.value)} placeholder="e.g. number plates and floor mats" />
                    </div>
                )}
                <div className={`cost-preview${preview.missing.length ? ' has-missing' : ''}`} aria-live="polite">
                    <div><span>Total of disclosed costs</span><strong className="num">{f.base_price ? formatPKR(preview.total) : '—'}</strong></div>
                    {preview.missing.length > 0 && (
                        <p><FaInfoCircle aria-hidden="true" /> Not provided: {preview.missing.join(', ')}. Buyers will see “Not provided”, and the Deal Score counts each missing cost at the highest amount other dealers disclosed for this car.</p>
                    )}
                </div>
            </fieldset>

            <fieldset className="form-fieldset">
                <legend>Booking, stock & delivery</legend>
                <div className="form-grid cols-3">
                    {moneyField('booking_amount', 'Booking amount (PKR)')}
                    <div className="form-group">
                        <label className="form-label" htmlFor="of-refundable">Booking refundable?</label>
                        <select id="of-refundable" className="form-select" value={f.booking_refundable} onChange={(e) => set('booking_refundable', e.target.value)}>
                            <option value="">Not stated</option><option value="true">Yes</option><option value="false">No</option>
                        </select>
                    </div>
                    <div className="form-group">
                        <label className="form-label" htmlFor="of-avail">Availability</label>
                        <select id="of-avail" className="form-select" value={f.availability_status} onChange={(e) => set('availability_status', e.target.value)}>
                            <option value="">Not stated</option><option value="in_stock">In stock</option><option value="incoming">Arriving soon</option>
                            <option value="on_order">On order</option><option value="unavailable">Unavailable</option>
                        </select>
                    </div>
                    <div className="form-group">
                        <label className="form-label" htmlFor="of-days">Delivery (days)</label>
                        <input id="of-days" className={`form-input${errors.delivery_estimate_days ? ' error' : ''}`} inputMode="numeric" value={f.delivery_estimate_days}
                            onChange={(e) => set('delivery_estimate_days', e.target.value.replace(/\D/g, ''))} placeholder="Not stated" />
                        {errors.delivery_estimate_days && <span className="error-text">{errors.delivery_estimate_days}</span>}
                    </div>
                    <div className="form-group">
                        <label className="form-label" htmlFor="of-expiry">Offer valid until</label>
                        <input id="of-expiry" type="date" className={`form-input${errors.offer_expiry ? ' error' : ''}`} min={minDate} max={maxDate} value={f.offer_expiry} onChange={(e) => set('offer_expiry', e.target.value)} />
                        {errors.offer_expiry && <span className="error-text">{errors.offer_expiry}</span>}
                    </div>
                </div>
                <div className="form-grid" style={{ marginTop: '0.75rem' }}>
                    <div className="form-group">
                        <label className="form-label" htmlFor="of-terms">Payment terms</label>
                        <textarea id="of-terms" className="form-textarea short" maxLength={500} value={f.payment_terms} onChange={(e) => set('payment_terms', e.target.value)} placeholder="e.g. Full payment by pay order before delivery" />
                    </div>
                    <div className="form-group">
                        <label className="form-label" htmlFor="of-refund">Refund policy</label>
                        <textarea id="of-refund" className="form-textarea short" maxLength={500} value={f.refund_policy} onChange={(e) => set('refund_policy', e.target.value)} placeholder="e.g. Booking refundable in full before invoicing" />
                    </div>
                </div>
            </fieldset>

            {!canPublish && <p className="strength-text">{publishBlockReason}</p>}
            <div className="modal-actions">
                <button type="button" className="btn btn-outline" onClick={onCancel}>Cancel</button>
                {(!offer || offer.status === 'draft' || offer.status === 'paused') && (
                    <button type="submit" className="btn btn-outline" disabled={!!saving}>{saving === 'draft' ? 'Saving…' : offer ? 'Save' : 'Save as draft'}</button>
                )}
                <button type="button" className="btn btn-primary" disabled={!!saving || !canPublish} onClick={() => submit('published')}
                    title={canPublish ? undefined : publishBlockReason}>
                    {saving === 'published' ? 'Publishing…' : publishLabel}
                </button>
            </div>
        </form>
    );
}

export default OfferForm;
