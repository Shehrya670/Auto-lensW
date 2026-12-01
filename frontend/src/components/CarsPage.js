import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { FaSearch, FaTimes, FaSlidersH } from 'react-icons/fa';
import api from '../api';
import VariantCard, { VariantCardSkeleton } from './VariantCard';
import { formatLakh } from '../lib/format';

// Launch brands: used until the API answers (and if it fails) so the brand filter is never empty.
const LAUNCH_BRANDS = ['Changan', 'Haval', 'Honda', 'Hyundai', 'Kia', 'Suzuki', 'Toyota']
    .map((name) => ({ name, slug: name.toLowerCase() }));

const BODY_TYPES = [['sedan', 'Sedan'], ['hatchback', 'Hatchback'], ['suv', 'SUV'], ['crossover', 'Crossover']];
const TRANSMISSIONS = [['automatic', 'Automatic'], ['cvt', 'CVT'], ['dct', 'DCT'], ['manual', 'Manual']];
const FUELS = [['petrol', 'Petrol'], ['hybrid', 'Hybrid'], ['phev', 'Plug-in hybrid'], ['electric', 'Electric'], ['diesel', 'Diesel']];
const DELIVERY = [['0', 'Immediate'], ['7', 'Within a week'], ['14', 'Within 2 weeks'], ['30', 'Within a month']];
const SORTS = [
    ['highest_score', 'Highest Deal Score'],
    ['lowest_total', 'Lowest total cost'],
    ['fastest_delivery', 'Fastest delivery'],
    ['available_now', 'Available immediately'],
    ['most_offers', 'Most dealer offers'],
    ['price_asc', 'Ex-factory price: low to high'],
    ['price_desc', 'Ex-factory price: high to low'],
];
const PAGE_SIZE = 12;
const FILTER_KEYS = ['q', 'brand', 'model', 'variant', 'body_type', 'transmission', 'fuel_type', 'min_price', 'max_price', 'city', 'availability', 'max_delivery_days'];

function useDebouncedParam(params, setParam, key) {
    const urlValue = params.get(key) || '';
    const [value, setValue] = useState(urlValue);
    const timer = useRef(null);
    useEffect(() => { setValue(urlValue); }, [urlValue]);
    const onChange = (next) => {
        setValue(next);
        clearTimeout(timer.current);
        timer.current = setTimeout(() => setParam(key, next.trim()), 350);
    };
    useEffect(() => () => clearTimeout(timer.current), []);
    return [value, onChange];
}

function CarsPage() {
    const [params, setParams] = useSearchParams();
    const [brands, setBrands] = useState(LAUNCH_BRANDS);
    const [models, setModels] = useState([]);
    const [cities, setCities] = useState([]);
    const [result, setResult] = useState(null);
    const [status, setStatus] = useState('loading');
    const [error, setError] = useState('');
    const [filtersOpen, setFiltersOpen] = useState(false);

    const brand = params.get('brand') || '';
    const sort = params.get('sort') || 'highest_score';
    const page = Number(params.get('page')) || 1;

    /** Update one URL param; changing any filter resets to page 1. */
    const setParam = useCallback((key, value) => {
        setParams((prev) => {
            const next = new URLSearchParams(prev);
            if (value) next.set(key, value); else next.delete(key);
            if (key !== 'page') next.delete('page');
            if (key === 'brand') { next.delete('model'); next.delete('variant'); }
            if (key === 'model') next.delete('variant');
            return next;
        });
        if (key === 'page') window.scrollTo({ top: 0, behavior: 'smooth' });
    }, [setParams]);

    const [q, setQ] = useDebouncedParam(params, setParam, 'q');
    const [minPrice, setMinPrice] = useDebouncedParam(params, setParam, 'min_price');
    const [maxPrice, setMaxPrice] = useDebouncedParam(params, setParam, 'max_price');

    useEffect(() => {
        api.get('/catalog/brands').then((r) => { if (r.data.brands?.length) setBrands(r.data.brands); }).catch(() => {});
        api.get('/catalog/cities').then((r) => setCities(r.data.cities || [])).catch(() => {});
    }, []);

    useEffect(() => {
        if (!brand) { setModels([]); return undefined; }
        let alive = true;
        api.get('/catalog/models', { params: { brand } })
            .then((r) => { if (alive) setModels(r.data.models || []); })
            .catch(() => { if (alive) setModels([]); });
        return () => { alive = false; };
    }, [brand]);

    // Fetch results whenever the URL changes.
    const queryString = params.toString();
    useEffect(() => {
        let alive = true;
        const query = { sort, page, limit: PAGE_SIZE };
        for (const key of FILTER_KEYS) {
            const v = params.get(key);
            if (v) query[key] = v;
        }
        setStatus('loading');
        api.get('/catalog/cars', { params: query })
            .then((r) => { if (alive) { setResult(r.data); setStatus('ready'); } })
            .catch((err) => {
                if (!alive) return;
                const body = err.response?.data;
                setError(body?.errors?.[0]?.message || body?.error || 'The marketplace could not be loaded.');
                setStatus('error');
            });
        return () => { alive = false; };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [queryString]);

    const clearAll = () => setParams(sort !== 'highest_score' ? { sort } : {});

    const activeChips = useMemo(() => {
        const label = {
            q: (v) => `“${v}”`,
            brand: (v) => brands.find((b) => b.slug === v)?.name || v,
            model: (v) => models.find((m) => m.slug === v)?.name || v,
            variant: () => 'Exact variant',
            body_type: (v) => BODY_TYPES.find(([k]) => k === v)?.[1] || v,
            transmission: (v) => TRANSMISSIONS.find(([k]) => k === v)?.[1] || v,
            fuel_type: (v) => FUELS.find(([k]) => k === v)?.[1] || v,
            min_price: (v) => `From PKR ${formatLakh(v)}`,
            max_price: (v) => `Up to PKR ${formatLakh(v)}`,
            city: (v) => v,
            availability: (v) => (v === 'in_stock' ? 'In stock now' : 'Has dealer offers'),
            max_delivery_days: (v) => DELIVERY.find(([k]) => k === v)?.[1] || `${v} days`,
        };
        return FILTER_KEYS.filter((k) => params.get(k)).map((k) => ({ key: k, text: label[k](params.get(k)) }));
    }, [params, brands, models]);

    const select = (name, key, options, placeholder) => (
        <select className="filter-select" name={name} id={`f-${key}`} value={params.get(key) || ''} onChange={(e) => setParam(key, e.target.value)}>
            <option value="">{placeholder}</option>
            {options.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
        </select>
    );

    return (
        <div className="cars-page-layout">
            <aside className={`filters-sidebar${filtersOpen ? ' open' : ''}`} aria-label="Filters">
                <div className="filters-header">
                    <span className="filters-title">Filters</span>
                    <button type="button" className="clear-filters" onClick={clearAll}>Clear all</button>
                </div>

                <div className="filter-group">
                    <label className="filter-label" htmlFor="f-brand">Brand</label>
                    {select('make', 'brand', brands.map((b) => [b.slug, b.name]), 'All brands')}
                </div>
                <div className="filter-group">
                    <label className="filter-label" htmlFor="f-model">Model</label>
                    <select className="filter-select" name="model" id="f-model" value={params.get('model') || ''}
                        onChange={(e) => setParam('model', e.target.value)} disabled={!brand}>
                        <option value="">{brand ? 'All models' : 'Choose a brand first'}</option>
                        {models.map((m) => <option key={m.slug} value={m.slug}>{m.name}</option>)}
                    </select>
                </div>
                <div className="filter-group">
                    <label className="filter-label" htmlFor="f-city">City</label>
                    {select('city', 'city', cities.map((c) => [c.city, c.city]), 'All cities')}
                </div>
                <div className="filter-group">
                    <label className="filter-label" htmlFor="f-min">Ex-factory price (PKR)</label>
                    <div className="price-range">
                        <input id="f-min" className="filter-input" type="number" min="0" step="100000" inputMode="numeric"
                            placeholder="Min" value={minPrice} onChange={(e) => setMinPrice(e.target.value)} />
                        <span>–</span>
                        <input className="filter-input" type="number" min="0" step="100000" inputMode="numeric"
                            placeholder="Max" aria-label="Maximum price" value={maxPrice} onChange={(e) => setMaxPrice(e.target.value)} />
                    </div>
                </div>
                <div className="filter-group">
                    <label className="filter-label" htmlFor="f-availability">Availability</label>
                    {select('availability', 'availability', [['in_stock', 'In stock now'], ['has_offers', 'Has dealer offers']], 'Any')}
                </div>
                <div className="filter-group">
                    <label className="filter-label" htmlFor="f-max_delivery_days">Delivery time</label>
                    {select('max_delivery_days', 'max_delivery_days', DELIVERY, 'Any')}
                </div>
                <div className="filter-group">
                    <label className="filter-label" htmlFor="f-body_type">Body type</label>
                    {select('body_type', 'body_type', BODY_TYPES, 'Any')}
                </div>
                <div className="filter-group">
                    <label className="filter-label" htmlFor="f-transmission">Transmission</label>
                    {select('transmission', 'transmission', TRANSMISSIONS, 'Any')}
                </div>
                <div className="filter-group">
                    <label className="filter-label" htmlFor="f-fuel_type">Fuel type</label>
                    {select('fuel_type', 'fuel_type', FUELS, 'Any')}
                </div>
                <button type="button" className="btn btn-primary btn-full mobile-only" onClick={() => setFiltersOpen(false)}>
                    Show results
                </button>
            </aside>

            <main className="cars-main">
                <header className="market-head">
                    <h1 className="page-title">New cars</h1>
                    <p className="section-subtitle" style={{ marginTop: '0.25rem' }}>
                        Every listing is one exact variant. Open it to compare all live dealer offers side by side.
                    </p>
                </header>

                <div className="search-toolbar">
                    <div className="search-box">
                        <FaSearch className="search-icon" aria-hidden="true" />
                        <input type="text" value={q} onChange={(e) => setQ(e.target.value)} maxLength={80}
                            placeholder="Search brand, model or variant…" aria-label="Search cars" />
                        {q && (
                            <button type="button" className="input-icon-right" aria-label="Clear search" onClick={() => { setQ(''); setParam('q', ''); }}>
                                <FaTimes />
                            </button>
                        )}
                    </div>
                    <button type="button" className="btn btn-outline mobile-filter-toggle" onClick={() => setFiltersOpen(true)}>
                        <FaSlidersH aria-hidden="true" /> Filters{activeChips.length ? ` (${activeChips.length})` : ''}
                    </button>
                    <select className="sort-select" value={sort} onChange={(e) => setParam('sort', e.target.value)} aria-label="Sort by">
                        {SORTS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
                    </select>
                </div>

                {activeChips.length > 0 && (
                    <div className="active-filters">
                        {activeChips.map((c) => (
                            <button type="button" key={c.key} className="filter-chip" onClick={() => setParam(c.key, '')} aria-label={`Remove filter ${c.text}`}>
                                {c.text} <FaTimes aria-hidden="true" />
                            </button>
                        ))}
                        <button type="button" className="clear-filters" onClick={clearAll}>Clear all</button>
                    </div>
                )}

                <p className="results-count" aria-live="polite">
                    {status === 'loading' ? 'Searching…'
                        : status === 'ready' ? `${result.total} car${result.total === 1 ? '' : 's'} found` : ''}
                </p>

                {status === 'loading' && (
                    <div className="variant-grid">{Array.from({ length: 6 }, (_, i) => <VariantCardSkeleton key={i} />)}</div>
                )}

                {status === 'error' && (
                    <div className="empty-state" role="alert">
                        <h3>Something went wrong</h3>
                        <p>{error}</p>
                        <button type="button" className="btn btn-outline" onClick={clearAll}>Reset filters</button>
                    </div>
                )}

                {status === 'ready' && result.cars.length === 0 && (
                    <div className="empty-state">
                        <h3>No cars match these filters</h3>
                        <p>Try removing a filter, widening the price range or choosing another city.</p>
                        <button type="button" className="btn btn-primary" onClick={clearAll}>Clear all filters</button>
                    </div>
                )}

                {status === 'ready' && result.cars.length > 0 && (
                    <>
                        <div className="variant-grid">
                            {result.cars.map((car) => <VariantCard key={car.id} car={car} />)}
                        </div>
                        {result.total_pages > 1 && (
                            <nav className="pagination" aria-label="Pages">
                                <button type="button" className="btn btn-outline btn-sm" disabled={page <= 1}
                                    onClick={() => setParam('page', String(page - 1))}>Previous</button>
                                <span>Page {page} of {result.total_pages}</span>
                                <button type="button" className="btn btn-outline btn-sm" disabled={page >= result.total_pages}
                                    onClick={() => setParam('page', String(page + 1))}>Next</button>
                            </nav>
                        )}
                    </>
                )}
            </main>
        </div>
    );
}

export default CarsPage;
