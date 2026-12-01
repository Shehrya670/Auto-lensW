import React, { useCallback, useEffect, useState } from 'react';
import { FaPlus } from 'react-icons/fa';
import api from '../../api';
import { useDealer } from '../../context/DealerContext';
import { useToast } from '../Toast';
import DealerLayout from './DealerLayout';
import VariantPicker from './VariantPicker';
import Modal from '../ui/Modal';
import { formatDays } from '../../lib/format';

const STATUSES = [['in_stock', 'In stock'], ['incoming', 'Arriving soon'], ['on_order', 'On order'], ['unavailable', 'Unavailable'], ['sold', 'Sold']];
const label = (s) => STATUSES.find(([k]) => k === s)?.[1] || s;
const EMPTY = { variant_id: null, colour: '', stock_quantity: '1', availability_status: 'in_stock', delivery_estimate_days: '' };

function InventoryForm({ item, onSaved, onCancel }) {
    const toast = useToast();
    const [f, setF] = useState(item ? {
        variant_id: item.variant_id, colour: item.colour, stock_quantity: String(item.stock_quantity),
        availability_status: item.availability_status, delivery_estimate_days: item.delivery_estimate_days ?? '',
    } : EMPTY);
    const [errors, setErrors] = useState({});
    const [saving, setSaving] = useState(false);
    const set = (k, v) => { setF((x) => ({ ...x, [k]: v })); setErrors((x) => ({ ...x, [k]: '', general: '' })); };

    const submit = async (e) => {
        e.preventDefault();
        const err = {};
        if (!item && !f.variant_id) err.variant_id = 'Choose the exact variant.';
        if (!f.colour.trim()) err.colour = 'Enter a colour, or “Any”.';
        if (!/^\d+$/.test(f.stock_quantity)) err.stock_quantity = 'Enter a whole number.';
        if (f.delivery_estimate_days !== '' && !/^\d+$/.test(String(f.delivery_estimate_days))) err.delivery_estimate_days = 'Enter days as a whole number.';
        if (f.availability_status === 'in_stock' && Number(f.stock_quantity) === 0) err.stock_quantity = 'In-stock cars need a quantity of at least 1.';
        if (Object.keys(err).length) { setErrors(err); return; }
        const payload = {
            colour: f.colour.trim(), stock_quantity: Number(f.stock_quantity), availability_status: f.availability_status,
            delivery_estimate_days: f.delivery_estimate_days === '' ? null : Number(f.delivery_estimate_days),
        };
        if (!item) payload.variant_id = f.variant_id;
        setSaving(true);
        try {
            const r = item ? await api.put(`/dealer/inventory/${item.id}`, payload) : await api.post('/dealer/inventory', payload);
            toast.success(item ? 'Inventory updated' : 'Car added to inventory');
            onSaved(r.data.item);
        } catch (ex) {
            setErrors({ general: ex.response?.data?.error || 'Inventory could not be saved.' });
        } finally {
            setSaving(false);
        }
    };

    return (
        <form onSubmit={submit} noValidate className="auth-form">
            {errors.general && <div className="alert alert-error" role="alert">{errors.general}</div>}
            {item
                ? <p className="modal-summary"><span>{item.brand_name} {item.model_name} {item.variant_name} ({item.model_year})</span></p>
                : <VariantPicker value={f.variant_id} onChange={(id) => set('variant_id', id)} error={errors.variant_id} idPrefix="inv" />}
            <div className="form-grid">
                <div className="form-group">
                    <label className="form-label" htmlFor="inv-colour">Colour</label>
                    <input id="inv-colour" className={`form-input${errors.colour ? ' error' : ''}`} value={f.colour} maxLength={40} placeholder="e.g. Super White or Any" onChange={(e) => set('colour', e.target.value)} />
                    {errors.colour && <span className="error-text">{errors.colour}</span>}
                </div>
                <div className="form-group">
                    <label className="form-label" htmlFor="inv-qty">Stock quantity</label>
                    <input id="inv-qty" className={`form-input${errors.stock_quantity ? ' error' : ''}`} inputMode="numeric" value={f.stock_quantity} onChange={(e) => set('stock_quantity', e.target.value.replace(/\D/g, ''))} />
                    {errors.stock_quantity && <span className="error-text">{errors.stock_quantity}</span>}
                </div>
                <div className="form-group">
                    <label className="form-label" htmlFor="inv-status">Availability</label>
                    <select id="inv-status" className="form-select" value={f.availability_status} onChange={(e) => set('availability_status', e.target.value)}>
                        {STATUSES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                    </select>
                </div>
                <div className="form-group">
                    <label className="form-label" htmlFor="inv-days">Delivery estimate (days)</label>
                    <input id="inv-days" className={`form-input${errors.delivery_estimate_days ? ' error' : ''}`} inputMode="numeric" placeholder="Leave empty if unknown"
                        value={f.delivery_estimate_days} onChange={(e) => set('delivery_estimate_days', e.target.value.replace(/\D/g, ''))} />
                    {errors.delivery_estimate_days && <span className="error-text">{errors.delivery_estimate_days}</span>}
                </div>
            </div>
            {item?.live_offers > 0 && <p className="strength-text">Changing availability or delivery also updates the {item.live_offers} live offer{item.live_offers === 1 ? '' : 's'} using this stock.</p>}
            <div className="modal-actions">
                <button type="button" className="btn btn-outline" onClick={onCancel}>Cancel</button>
                <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Saving…' : item ? 'Save changes' : 'Add to inventory'}</button>
            </div>
        </form>
    );
}

function DealerInventory() {
    const { dealer } = useDealer();
    const toast = useToast();
    const [items, setItems] = useState(null);
    const [editing, setEditing] = useState(null); // null | 'new' | item
    const [deleting, setDeleting] = useState(null);
    const readOnly = dealer.verification_status === 'suspended';

    const load = useCallback(() => api.get('/dealer/inventory').then((r) => setItems(r.data.inventory)).catch(() => setItems([])), []);
    useEffect(() => { load(); }, [load]);

    const saved = () => { setEditing(null); load(); };
    const confirmDelete = async () => {
        try {
            await api.delete(`/dealer/inventory/${deleting.id}`);
            toast.success('Inventory line removed');
            load();
        } catch (ex) {
            toast.error(ex.response?.data?.error || 'Could not remove this line.');
        } finally {
            setDeleting(null);
        }
    };

    return (
        <DealerLayout title="Inventory" subtitle="The cars you have in stock or can order. Offers can be linked to a stock line."
            actions={!readOnly && <button type="button" className="btn btn-primary" onClick={() => setEditing('new')}><FaPlus aria-hidden="true" /> Add car</button>}>
            {items === null ? <div className="skeleton" style={{ height: 200 }} />
                : items.length === 0 ? (
                    <div className="empty-state">
                        <h3>No cars in your inventory yet</h3>
                        <p>Add the variants you stock or can order, with colour, quantity and delivery time.</p>
                        {!readOnly && <button type="button" className="btn btn-primary" onClick={() => setEditing('new')}>Add your first car</button>}
                    </div>
                ) : (
                    <div className="table-card">
                        <div className="table-scroll">
                            <table className="data-table manage-table">
                                <thead>
                                    <tr><th scope="col">Car</th><th scope="col">Colour</th><th scope="col">Stock</th><th scope="col">Availability</th><th scope="col">Delivery</th><th scope="col">Live offers</th><th scope="col"><span className="visually-hidden">Actions</span></th></tr>
                                </thead>
                                <tbody>
                                    {items.map((i) => (
                                        <tr key={i.id}>
                                            <td><strong>{i.brand_name} {i.model_name}</strong><span className="cell-sub">{i.variant_name} · {i.model_year}</span></td>
                                            <td>{i.colour}</td>
                                            <td className="num">{i.stock_quantity}</td>
                                            <td><span className={`badge ${i.availability_status === 'in_stock' ? 'badge-accent' : 'badge-muted'}`}>{label(i.availability_status)}</span></td>
                                            <td>{formatDays(i.delivery_estimate_days)}</td>
                                            <td className="num">{i.live_offers}</td>
                                            <td className="row-actions">
                                                {!readOnly && <>
                                                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(i)}>Edit</button>
                                                    <button type="button" className="btn btn-ghost btn-sm danger-text" onClick={() => setDeleting(i)}>Remove</button>
                                                </>}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>
                )}

            {editing && (
                <Modal title={editing === 'new' ? 'Add a car to inventory' : 'Edit inventory'} onClose={() => setEditing(null)} wide>
                    <InventoryForm item={editing === 'new' ? null : editing} onSaved={saved} onCancel={() => setEditing(null)} />
                </Modal>
            )}
            {deleting && (
                <Modal title="Remove this inventory line?" onClose={() => setDeleting(null)} role="alertdialog">
                    <p className="section-subtitle" style={{ marginTop: 0, marginBottom: '1.25rem' }}>
                        {deleting.brand_name} {deleting.model_name} {deleting.variant_name} · {deleting.colour}. Offers linked to it keep their history.
                    </p>
                    <div className="modal-actions">
                        <button type="button" className="btn btn-outline" onClick={() => setDeleting(null)} autoFocus>Keep</button>
                        <button type="button" className="btn btn-danger" onClick={confirmDelete}>Remove</button>
                    </div>
                </Modal>
            )}
        </DealerLayout>
    );
}

export default DealerInventory;
