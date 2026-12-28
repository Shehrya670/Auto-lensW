import React, { useEffect, useState } from 'react';
import { FaCalculator, FaGavel } from 'react-icons/fa';
import api from '../../api';
import { useAuth } from '../../context/AuthContext';
import { formatPKR, formatLakh } from '../../lib/format';

/**
 * Instant Car Valuation Estimator + Phase 2 C2B Reverse Dealer Auction Stub (/valuation)
 */
function ValuationPage() {
    const { user } = useAuth();
    const [form, setForm] = useState({ make: 'Toyota', model: 'Corolla', model_year: 2022, mileage_km: 35000, city: 'Islamabad' });
    const [result, setResult] = useState(null);
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);

    const [auctions, setAuctions] = useState([]);
    const [mine, setMine] = useState([]);
    const [selectedVehicleId, setSelectedVehicleId] = useState('');
    const [reservePrice, setReservePrice] = useState('');
    const [bidDrafts, setBidDrafts] = useState({});
    const [auctionMsg, setAuctionMsg] = useState('');

    useEffect(() => {
        if (!user) return;
        api.get('/stubs/wholesale-auctions').then((r) => setAuctions(r.data?.auctions || [])).catch(() => {});
        api.get('/vehicles/mine').then((r) => {
            const list = r.data?.vehicles || [];
            setMine(list);
            if (list.length > 0) setSelectedVehicleId(String(list[0].id));
        }).catch(() => {});
    }, [user]);

    const handleEstimate = async (e) => {
        e.preventDefault();
        setBusy(true);
        setError('');
        setResult(null);
        try {
            const res = await api.post('/valuation/estimate', {
                ...form,
                model_year: Number(form.model_year),
                mileage_km: form.mileage_km ? Number(form.mileage_km) : null,
            });
            setResult(res.data?.valuation || null);
        } catch (err) {
            setError(err.response?.data?.error || 'Could not compute valuation.');
        } finally {
            setBusy(false);
        }
    };

    const handleOpenAuction = async (e) => {
        e.preventDefault();
        if (!selectedVehicleId) return;
        setAuctionMsg('');
        setError('');
        try {
            const res = await api.post('/stubs/wholesale-auctions', {
                vehicle_id: Number(selectedVehicleId),
                reserve_price: reservePrice ? Number(reservePrice) : null,
            });
            setAuctionMsg(res.data?.note || 'C2B wholesale auction stub created.');
            const list = await api.get('/stubs/wholesale-auctions');
            setAuctions(list.data?.auctions || []);
        } catch (err) {
            setError(err.response?.data?.error || 'Could not open reverse auction.');
        }
    };

    const handlePlaceBid = async (auctionId) => {
        const amount = Number(bidDrafts[auctionId]);
        if (!amount) return;
        setAuctionMsg('');
        setError('');
        try {
            await api.post(`/stubs/wholesale-auctions/${auctionId}/bid`, { bid_amount: amount });
            setAuctionMsg('Dealer wholesale bid recorded (Phase 2 stub).');
            const list = await api.get('/stubs/wholesale-auctions');
            setAuctions(list.data?.auctions || []);
        } catch (err) {
            setError(err.response?.data?.error || 'Could not place wholesale bid.');
        }
    };

    return (
        <div className="capture-page">
            <div className="capture-header">
                <div>
                    <span className="eyebrow"><FaCalculator aria-hidden="true" /> Market Intelligence</span>
                    <h1>Instant Car Valuation &amp; Dealer Offers</h1>
                    <p className="capture-subtitle">
                        Estimate your vehicle’s fair Pakistani market band from verified AutoLens comps, or preview Phase 2 instant C2B dealer reverse auctions.
                    </p>
                </div>
            </div>

            {error && <div className="alert alert-error" role="alert" style={{ marginBottom: '1rem' }}>{error}</div>}
            {auctionMsg && <div className="alert alert-success" role="status" style={{ marginBottom: '1rem' }}>{auctionMsg}</div>}

            <section className="capture-card" style={{ marginBottom: '1.25rem' }}>
                <h2>Instant Price Band Estimator</h2>
                <form onSubmit={handleEstimate} className="capture-form-grid">
                    <label className="field"><span>Make</span><input value={form.make} onChange={(e) => setForm({ ...form, make: e.target.value })} required /></label>
                    <label className="field"><span>Model</span><input value={form.model} onChange={(e) => setForm({ ...form, model: e.target.value })} required /></label>
                    <label className="field"><span>Model Year</span><input type="number" min="1990" max="2027" value={form.model_year} onChange={(e) => setForm({ ...form, model_year: e.target.value })} required /></label>
                    <label className="field"><span>Mileage (km)</span><input type="number" min="0" value={form.mileage_km} onChange={(e) => setForm({ ...form, mileage_km: e.target.value })} /></label>
                    <label className="field"><span>City</span><input value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} /></label>
                    <div style={{ display: 'flex', alignItems: 'flex-end' }}>
                        <button type="submit" className="btn btn-primary btn-full" disabled={busy}>
                            {busy ? 'Calculating…' : 'Get Fair Price Range'}
                        </button>
                    </div>
                </form>

                {result && (
                    <div className="cert-section-box" style={{ marginTop: '1rem' }}>
                        <div className="showroom-badges" style={{ marginBottom: '0.5rem' }}>
                            <span className={`badge ${result.source === 'verified_autolens_comps' ? 'badge-pistachio' : 'badge-tint'}`}>
                                {result.source === 'verified_autolens_comps' ? `Based on ${result.comp_count} Verified AutoLens Comps` : 'Indicative Heuristic Stub'}
                            </span>
                            <span className="badge badge-tint">Confidence: {result.confidence}</span>
                        </div>
                        <div className="capture-form-grid">
                            <div><span className="capture-hint">Low Band</span><div style={{ fontWeight: 700, fontSize: '1.15rem' }}>{formatPKR(result.low_pkr)}</div><div className="capture-hint">{formatLakh(result.low_pkr)}</div></div>
                            <div><span className="capture-hint">Fair Midpoint</span><div style={{ fontWeight: 800, fontSize: '1.35rem', color: '#183D35' }}>{formatPKR(result.mid_pkr)}</div><div className="capture-hint">{formatLakh(result.mid_pkr)}</div></div>
                            <div><span className="capture-hint">High Band</span><div style={{ fontWeight: 700, fontSize: '1.15rem' }}>{formatPKR(result.high_pkr)}</div><div className="capture-hint">{formatLakh(result.high_pkr)}</div></div>
                        </div>
                        {result.note && <p className="capture-hint" style={{ marginTop: '0.5rem' }}>{result.note}</p>}
                    </div>
                )}
            </section>

            <section className="capture-card">
                <div className="capture-step-head">
                    <h2><FaGavel aria-hidden="true" /> C2B Reverse Dealer Auction (Phase 2 Stub)</h2>
                    <span className="badge badge-tint">STUB</span>
                </div>
                <p className="capture-hint">List a 3D-scanned vehicle for verified dealerships to bid on anonymously within 24 hours.</p>

                {mine.length > 0 && (
                    <form onSubmit={handleOpenAuction} className="capture-form-grid" style={{ marginBottom: '1rem' }}>
                        <label className="field">
                            <span>Your 3D Vehicle</span>
                            <select value={selectedVehicleId} onChange={(e) => setSelectedVehicleId(e.target.value)}>
                                {mine.map((v) => <option key={v.id} value={v.id}>{v.title}</option>)}
                            </select>
                        </label>
                        <label className="field">
                            <span>Reserve Price (PKR, optional)</span>
                            <input type="number" min="50000" value={reservePrice} onChange={(e) => setReservePrice(e.target.value)} placeholder="e.g., 6000000" />
                        </label>
                        <div style={{ display: 'flex', alignItems: 'flex-end' }}>
                            <button type="submit" className="btn btn-outline btn-full">Start 24h Auction Stub</button>
                        </div>
                    </form>
                )}

                {auctions.length === 0 ? (
                    <p className="capture-hint">No open reverse auctions right now.</p>
                ) : (
                    <div style={{ display: 'grid', gap: '0.65rem' }}>
                        {auctions.map((a) => (
                            <div key={a.id} className="cert-section-box" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.6rem' }}>
                                <div>
                                    <strong>{a.vehicle_title}</strong>
                                    <div className="capture-hint">{a.city} · Bids: {a.bid_count || 0}{a.auction_grade ? ` · Grade ${a.auction_grade}` : ''}</div>
                                </div>
                                {user?.user_type === 'dealer' && (
                                    <div style={{ display: 'flex', gap: '0.45rem' }}>
                                        <input type="number" placeholder="Dealer bid PKR" value={bidDrafts[a.id] || ''} onChange={(e) => setBidDrafts({ ...bidDrafts, [a.id]: e.target.value })} style={{ width: '140px' }} />
                                        <button type="button" className="btn btn-primary btn-sm" onClick={() => handlePlaceBid(a.id)}>Place Bid</button>
                                    </div>
                                )}
                            </div>
                        ))}
                    </div>
                )}
            </section>
        </div>
    );
}

export default ValuationPage;
