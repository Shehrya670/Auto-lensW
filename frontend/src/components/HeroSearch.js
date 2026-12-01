import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { FaSearch } from 'react-icons/fa';
import api from '../api';

const BUDGETS = [
    { value: '', label: 'Any budget' },
    { value: '3000000', label: 'Up to 30 lakh' },
    { value: '5000000', label: 'Up to 50 lakh' },
    { value: '7500000', label: 'Up to 75 lakh' },
    { value: '10000000', label: 'Up to 1 crore' },
    { value: '15000000', label: 'Up to 1.5 crore' },
];

function HeroSearch() {
    const navigate = useNavigate();
    const [q, setQ] = useState('');
    const [brand, setBrand] = useState('');
    const [model, setModel] = useState('');
    const [variant, setVariant] = useState('');
    const [city, setCity] = useState('');
    const [budget, setBudget] = useState('');

    const [brands, setBrands] = useState([]);
    const [models, setModels] = useState([]);
    const [variants, setVariants] = useState([]);
    const [cities, setCities] = useState([]);

    useEffect(() => {
        api.get('/catalog/brands').then((r) => setBrands(r.data.brands || [])).catch(() => {});
        api.get('/catalog/cities').then((r) => setCities(r.data.cities || [])).catch(() => {});
    }, []);

    useEffect(() => {
        setModel(''); setModels([]);
        if (!brand) return;
        let alive = true;
        api.get('/catalog/models', { params: { brand } })
            .then((r) => { if (alive) setModels(r.data.models || []); })
            .catch(() => {});
        return () => { alive = false; };
    }, [brand]);

    useEffect(() => {
        setVariant(''); setVariants([]);
        if (!model) return;
        let alive = true;
        api.get('/catalog/variants', { params: { model } })
            .then((r) => { if (alive) setVariants(r.data.variants || []); })
            .catch(() => {});
        return () => { alive = false; };
    }, [model]);

    const handleSubmit = (e) => {
        e.preventDefault();
        const params = new URLSearchParams();
        if (q.trim()) params.set('q', q.trim());
        if (brand) params.set('brand', brand);
        if (model) params.set('model', model);
        if (variant) params.set('variant', variant);
        if (city) params.set('city', city);
        if (budget) params.set('max_price', budget);
        const qs = params.toString();
        navigate(qs ? `/cars?${qs}` : '/cars');
    };

    return (
        <form className="hero-search" onSubmit={handleSubmit} role="search" aria-label="Find a new car">
            <div className="hero-search-box">
                <FaSearch className="search-icon" aria-hidden="true" />
                <input
                    type="text"
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                    placeholder="Search a car, e.g. Corolla Altis or Sportage"
                    aria-label="Search by car name"
                    maxLength={80}
                />
            </div>
            <div className="hero-search-grid">
                <label className="field-compact">
                    <span>Brand</span>
                    <select className="select" value={brand} onChange={(e) => setBrand(e.target.value)}>
                        <option value="">Any brand</option>
                        {brands.map((b) => <option key={b.slug} value={b.slug}>{b.name}</option>)}
                    </select>
                </label>
                <label className="field-compact">
                    <span>Model</span>
                    <select className="select" value={model} onChange={(e) => setModel(e.target.value)} disabled={!brand}>
                        <option value="">{brand ? 'Any model' : 'Choose brand'}</option>
                        {models.map((m) => <option key={m.slug} value={m.slug}>{m.name}</option>)}
                    </select>
                </label>
                <label className="field-compact">
                    <span>Variant</span>
                    <select className="select" value={variant} onChange={(e) => setVariant(e.target.value)} disabled={!model}>
                        <option value="">{model ? 'Any variant' : 'Choose model'}</option>
                        {variants.map((v) => <option key={v.slug} value={v.slug}>{v.variant_name} ({v.model_year})</option>)}
                    </select>
                </label>
                <label className="field-compact">
                    <span>City</span>
                    <select className="select" value={city} onChange={(e) => setCity(e.target.value)}>
                        <option value="">Any city</option>
                        {cities.map((c) => <option key={c.city} value={c.city}>{c.city}</option>)}
                    </select>
                </label>
                <label className="field-compact">
                    <span>Budget</span>
                    <select className="select" value={budget} onChange={(e) => setBudget(e.target.value)}>
                        {BUDGETS.map((b) => <option key={b.value} value={b.value}>{b.label}</option>)}
                    </select>
                </label>
                <button type="submit" className="btn btn-primary search-btn" style={{ alignSelf: 'end' }}>
                    <FaSearch aria-hidden="true" /> Find deals
                </button>
            </div>
        </form>
    );
}

export default HeroSearch;
