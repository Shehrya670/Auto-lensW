import React, { useEffect, useState } from 'react';
import api from '../../api';

/** Brand → model → exact variant selector backed by the catalogue API. Calls onChange(variantId | null). */
function VariantPicker({ value, onChange, error, idPrefix = 'vp' }) {
    const [brands, setBrands] = useState([]);
    const [models, setModels] = useState([]);
    const [variants, setVariants] = useState([]);
    const [brand, setBrand] = useState('');
    const [model, setModel] = useState('');

    useEffect(() => { api.get('/catalog/brands').then((r) => setBrands(r.data.brands || [])).catch(() => {}); }, []);
    useEffect(() => {
        setModels([]); setModel('');
        if (!brand) return;
        api.get('/catalog/models', { params: { brand } }).then((r) => setModels(r.data.models || [])).catch(() => {});
    }, [brand]);
    useEffect(() => {
        setVariants([]);
        if (!model) return;
        api.get('/catalog/variants', { params: { model } }).then((r) => setVariants(r.data.variants || [])).catch(() => {});
    }, [model]);

    return (
        <div className="form-grid cols-3">
            <div className="form-group">
                <label className="form-label" htmlFor={`${idPrefix}-brand`}>Brand</label>
                <select id={`${idPrefix}-brand`} className="form-select" value={brand} onChange={(e) => { setBrand(e.target.value); onChange(null); }}>
                    <option value="">Choose brand</option>
                    {brands.map((b) => <option key={b.slug} value={b.slug}>{b.name}</option>)}
                </select>
            </div>
            <div className="form-group">
                <label className="form-label" htmlFor={`${idPrefix}-model`}>Model</label>
                <select id={`${idPrefix}-model`} className="form-select" value={model} disabled={!brand} onChange={(e) => { setModel(e.target.value); onChange(null); }}>
                    <option value="">{brand ? 'Choose model' : 'Choose brand first'}</option>
                    {models.map((m) => <option key={m.slug} value={m.slug}>{m.name}</option>)}
                </select>
            </div>
            <div className="form-group">
                <label className="form-label" htmlFor={`${idPrefix}-variant`}>Exact variant</label>
                <select id={`${idPrefix}-variant`} className={`form-select${error ? ' error' : ''}`} value={value || ''} disabled={!model}
                    onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)} aria-invalid={!!error}>
                    <option value="">{model ? 'Choose variant' : 'Choose model first'}</option>
                    {variants.map((v) => <option key={v.id} value={v.id}>{v.variant_name} ({v.model_year})</option>)}
                </select>
                {error && <span className="error-text">{error}</span>}
            </div>
        </div>
    );
}

export default VariantPicker;
