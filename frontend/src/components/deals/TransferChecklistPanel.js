import React, { useEffect, useState } from 'react';
import { FaCheckCircle, FaClipboardList } from 'react-icons/fa';
import api from '../../api';

/**
 * Pakistan Biometric & Transfer Document Checklist (FR-DEAL-03 / UC-21).
 * Syncs live with /api/deals/:offerId/checklist for both buyer and seller.
 */
function TransferChecklistPanel({ offerId }) {
    const [items, setItems] = useState([]);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');

    useEffect(() => {
        if (!offerId) return undefined;
        let alive = true;
        setLoading(true);
        api.get(`/deals/${offerId}/checklist`)
            .then((res) => {
                if (alive) setItems(res.data?.checklist?.items_json || []);
            })
            .catch(() => { if (alive) setError('Could not load closing checklist.'); })
            .finally(() => { if (alive) setLoading(false); });
        return () => { alive = false; };
    }, [offerId]);

    const toggleItem = async (idx) => {
        const next = items.map((it, i) => (i === idx ? { ...it, done: !it.done } : it));
        setItems(next);
        setSaving(true);
        setError('');
        try {
            await api.put(`/deals/${offerId}/checklist`, { items: next });
        } catch (err) {
            setError(err.response?.data?.error || 'Could not update checklist.');
            setItems(items);
        } finally {
            setSaving(false);
        }
    };

    if (loading) return <p className="capture-hint">Loading Pakistan transfer checklist…</p>;
    const doneCount = items.filter((i) => i.done).length;

    return (
        <div className="cert-section-box" style={{ marginTop: '0.75rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                <h4 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                    <FaClipboardList aria-hidden="true" /> Biometric Transfer &amp; Closing Checklist
                </h4>
                <span className={`badge ${doneCount === items.length && items.length > 0 ? 'badge-pistachio' : 'badge-tint'}`}>
                    {doneCount}/{items.length} Done{saving ? ' · Saving…' : ''}
                </span>
            </div>
            {error && <div className="alert alert-error" role="alert">{error}</div>}
            <ul className="checklist-items" style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: '0.45rem' }}>
                {items.map((item, idx) => (
                    <li key={item.key || idx}>
                        <label style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', cursor: 'pointer', fontSize: '0.9rem' }}>
                            <input
                                type="checkbox"
                                checked={Boolean(item.done)}
                                onChange={() => toggleItem(idx)}
                            />
                            <span style={{ textDecoration: item.done ? 'line-through' : 'none', opacity: item.done ? 0.7 : 1 }}>
                                {item.done && <FaCheckCircle aria-hidden="true" style={{ color: '#183D35', marginRight: '0.35rem' }} />}
                                {item.label}
                            </span>
                        </label>
                    </li>
                ))}
            </ul>
        </div>
    );
}

export default TransferChecklistPanel;
