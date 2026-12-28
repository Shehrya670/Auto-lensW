import React, { useEffect, useState } from 'react';
import api from '../../api';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../Toast';
import BuyerLayout from './BuyerLayout';
import AccountSecurityPanel from './AccountSecurityPanel';
import { formatLakh } from '../../lib/format';

const PHONE_RE = /^\+?[0-9][0-9 -]{6,18}$/;

function BuyerProfile() {
    const { user, updateProfile } = useAuth();
    const toast = useToast();
    const [form, setForm] = useState({
        name: user?.name || '',
        phone: user?.phone || '',
        whatsapp_number: user?.whatsapp_number || '',
        city: user?.city || '',
        budget_max: user?.budget_max ?? '',
        preferred_brands: user?.preferred_brands || [],
    });
    const [brands, setBrands] = useState([]);
    const [cities, setCities] = useState([]);
    const [errors, setErrors] = useState({});
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        api.get('/taxonomy/brands').then((r) => setBrands(r.data.brands || [])).catch(() => {});
        api.get('/taxonomy/cities').then((r) => setCities(r.data.cities || [])).catch(() => {});
    }, []);

    const set = (key, value) => {
        setForm((f) => ({ ...f, [key]: value }));
        if (errors[key]) setErrors((e) => ({ ...e, [key]: '' }));
    };
    const toggleBrand = (slug) => set('preferred_brands', form.preferred_brands.includes(slug)
        ? form.preferred_brands.filter((b) => b !== slug) : [...form.preferred_brands, slug]);

    const validate = () => {
        const e = {};
        if (form.name.trim().length < 2) e.name = 'Name must be at least 2 characters.';
        if (form.phone.trim() && !PHONE_RE.test(form.phone.trim())) e.phone = 'Enter a valid phone number, e.g. +92 300 1234567.';
        if (form.whatsapp_number.trim() && !PHONE_RE.test(form.whatsapp_number.trim())) e.whatsapp_number = 'Enter a valid WhatsApp number, e.g. +92 300 1234567.';
        if (form.budget_max !== '' && (!/^\d+$/.test(String(form.budget_max)) || Number(form.budget_max) > 1e11)) e.budget_max = 'Enter your budget in whole rupees.';
        if (form.preferred_brands.length > 10) e.preferred_brands = 'Choose up to 10 brands.';
        return e;
    };

    const submit = async (ev) => {
        ev.preventDefault();
        const e = validate();
        if (Object.keys(e).length) { setErrors(e); return; }
        setSaving(true);
        const payload = {
            name: form.name.trim(),
            phone: form.phone.trim() ? form.phone.trim().replace(/[ -]/g, '') : (user?.phone ? '' : undefined),
            city: form.city || null,
            budget_max: form.budget_max === '' ? null : Number(form.budget_max),
            preferred_brands: form.preferred_brands,
        };
        if (form.whatsapp_number.trim() || user?.whatsapp_number) {
            payload.whatsapp_number = form.whatsapp_number.trim() ? form.whatsapp_number.trim().replace(/[ -]/g, '') : '';
        }
        const result = await updateProfile(payload);
        setSaving(false);
        if (result.success) toast.success('Profile saved');
        else setErrors({ general: result.error || 'Your profile could not be saved.' });
    };

    return (
        <BuyerLayout title="Profile & preferences" subtitle="Dealers see your name and phone only when you send them an enquiry.">
            <form className="settings-card" onSubmit={submit} noValidate>
                {errors.general && <div className="alert alert-error" role="alert">{errors.general}</div>}

                <h2 className="form-section-title" style={{ marginTop: 0 }}>Contact details</h2>
                <div className="form-grid">
                    <div className="form-group">
                        <label className="form-label" htmlFor="p-name">Full name</label>
                        <input id="p-name" className={`form-input${errors.name ? ' error' : ''}`} value={form.name}
                            onChange={(e) => set('name', e.target.value)} maxLength={100} aria-invalid={!!errors.name} />
                        {errors.name && <span className="error-text">{errors.name}</span>}
                    </div>
                    <div className="form-group">
                        <label className="form-label" htmlFor="p-email">Email</label>
                        <input id="p-email" className="form-input" value={user?.email || ''} readOnly aria-describedby="p-email-note" />
                        <span id="p-email-note" className="strength-text">Email can’t be changed here.</span>
                    </div>
                    <div className="form-group">
                        <label className="form-label" htmlFor="p-phone">Phone</label>
                        <input id="p-phone" type="tel" className={`form-input${errors.phone ? ' error' : ''}`} value={form.phone}
                            onChange={(e) => set('phone', e.target.value)} placeholder="+92 300 1234567" aria-invalid={!!errors.phone} />
                        {errors.phone && <span className="error-text">{errors.phone}</span>}
                    </div>
                    <div className="form-group">
                        <label className="form-label" htmlFor="p-whatsapp">WhatsApp number (optional)</label>
                        <input id="p-whatsapp" type="tel" className={`form-input${errors.whatsapp_number ? ' error' : ''}`} value={form.whatsapp_number}
                            onChange={(e) => set('whatsapp_number', e.target.value)} placeholder="+92 300 1234567" aria-invalid={!!errors.whatsapp_number} />
                        {errors.whatsapp_number && <span className="error-text">{errors.whatsapp_number}</span>}
                    </div>
                </div>

                <h2 className="form-section-title">Buying preferences</h2>
                <div className="form-grid">
                    <div className="form-group">
                        <label className="form-label" htmlFor="p-city">Preferred city</label>
                        <select id="p-city" className="form-select" value={form.city} onChange={(e) => set('city', e.target.value)}>
                            <option value="">No preference</option>
                            {[...new Set([...cities.map((c) => c.city), ...(form.city ? [form.city] : [])])].map((c) => <option key={c} value={c}>{c}</option>)}
                        </select>
                    </div>
                    <div className="form-group">
                        <label className="form-label" htmlFor="p-budget">Maximum budget (PKR)</label>
                        <input id="p-budget" className={`form-input${errors.budget_max ? ' error' : ''}`} inputMode="numeric" value={form.budget_max}
                            onChange={(e) => set('budget_max', e.target.value.replace(/[^\d]/g, ''))} placeholder="e.g. 6000000" aria-invalid={!!errors.budget_max} />
                        {errors.budget_max ? <span className="error-text">{errors.budget_max}</span>
                            : form.budget_max ? <span className="strength-text">≈ {formatLakh(form.budget_max)}</span> : null}
                    </div>
                </div>

                <fieldset className="brand-picker">
                    <legend className="form-label">Preferred brands</legend>
                    <div className="brand-chips">
                        {brands.map((b) => {
                            const on = form.preferred_brands.includes(b.slug);
                            return (
                                <button key={b.slug} type="button" className={`filter-chip${on ? '' : ' off'}`} aria-pressed={on} onClick={() => toggleBrand(b.slug)}>
                                    {b.name}
                                </button>
                            );
                        })}
                    </div>
                    {errors.preferred_brands && <span className="error-text">{errors.preferred_brands}</span>}
                </fieldset>

                <div className="modal-actions" style={{ marginTop: '1.5rem' }}>
                    <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Saving…' : 'Save changes'}</button>
                </div>
            </form>
            <AccountSecurityPanel />
        </BuyerLayout>
    );
}

export default BuyerProfile;
