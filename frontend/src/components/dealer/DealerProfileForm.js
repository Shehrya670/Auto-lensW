import React, { useState } from 'react';

const TYPES = [
    ['independent', 'Independent dealer'],
    ['authorized_sales', 'Authorised sales dealer'],
    ['authorized_3s', 'Authorised 3S dealer (sales, service, spares)'],
];
const PHONE_RE = /^\+?[0-9][0-9 -]{6,18}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const EMPTY_PROFILE = {
    business_name: '', owner_name: '', phone: '', email: '', city: '', address: '',
    dealership_type: 'independent', registration_number: '', description: '',
};

function validateProfile(f) {
    const e = {};
    if (f.business_name.trim().length < 2) e.business_name = 'Enter your business name.';
    if (f.owner_name.trim().length < 2) e.owner_name = 'Enter the owner’s name.';
    if (!PHONE_RE.test(f.phone.trim())) e.phone = 'Enter a valid phone number, e.g. +92 51 1234567.';
    if (!EMAIL_RE.test(f.email.trim())) e.email = 'Enter a valid email address.';
    if (f.city.trim().length < 2) e.city = 'Enter your city.';
    if (f.address.trim().length < 5) e.address = 'Enter the showroom address.';
    if (f.description.length > 1000) e.description = 'Keep the description under 1000 characters.';
    return e;
}

/** Shared by onboarding and the dealership profile page. Server-side validation is authoritative. */
function DealerProfileForm({ initial, submitLabel, onSubmit }) {
    const [form, setForm] = useState({ ...EMPTY_PROFILE, ...Object.fromEntries(Object.entries(initial || {}).map(([k, v]) => [k, v ?? ''])) });
    const [errors, setErrors] = useState({});
    const [saving, setSaving] = useState(false);

    const set = (k) => (e) => { setForm((f) => ({ ...f, [k]: e.target.value })); if (errors[k]) setErrors((x) => ({ ...x, [k]: '' })); };

    const submit = async (ev) => {
        ev.preventDefault();
        const e = validateProfile(form);
        if (Object.keys(e).length) { setErrors(e); return; }
        setSaving(true);
        const payload = Object.fromEntries(Object.keys(EMPTY_PROFILE).map((k) => [k, form[k].trim()]));
        payload.phone = payload.phone.replace(/[ -]/g, '');
        const result = await onSubmit(payload);
        setSaving(false);
        if (result?.errors) {
            setErrors(Object.fromEntries(result.errors.map((x) => [x.field, x.message])));
        } else if (result?.error) {
            setErrors({ general: result.error });
        }
    };

    const field = (key, label, props = {}) => (
        <div className={`form-group${props.full ? ' form-full' : ''}`}>
            <label className="form-label" htmlFor={`d-${key}`}>{label}</label>
            {props.textarea
                ? <textarea id={`d-${key}`} className={`form-textarea${errors[key] ? ' error' : ''}`} value={form[key]} onChange={set(key)} maxLength={1000} />
                : <input id={`d-${key}`} className={`form-input${errors[key] ? ' error' : ''}`} value={form[key]} onChange={set(key)}
                    type={props.type || 'text'} placeholder={props.placeholder} aria-invalid={!!errors[key]} />}
            {errors[key] && <span className="error-text">{errors[key]}</span>}
        </div>
    );

    return (
        <form className="settings-card" onSubmit={submit} noValidate>
            {errors.general && <div className="alert alert-error" role="alert">{errors.general}</div>}
            <h2 className="form-section-title" style={{ marginTop: 0 }}>Business</h2>
            <div className="form-grid">
                {field('business_name', 'Business name')}
                <div className="form-group">
                    <label className="form-label" htmlFor="d-dealership_type">Dealership type</label>
                    <select id="d-dealership_type" className="form-select" value={form.dealership_type} onChange={set('dealership_type')}>
                        {TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                    </select>
                </div>
                {field('owner_name', 'Owner name')}
                {field('registration_number', 'Business registration no. (optional)', { placeholder: 'e.g. NTN or SECP number' })}
            </div>
            <h2 className="form-section-title">Contact & location</h2>
            <div className="form-grid">
                {field('phone', 'Business phone', { type: 'tel', placeholder: '+92 51 1234567' })}
                {field('email', 'Business email', { type: 'email' })}
                {field('city', 'City', { placeholder: 'Islamabad' })}
                {field('address', 'Showroom address')}
                {field('description', 'About your dealership (optional)', { textarea: true, full: true })}
            </div>
            <div className="modal-actions" style={{ marginTop: '1.5rem' }}>
                <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Saving…' : submitLabel}</button>
            </div>
        </form>
    );
}

export default DealerProfileForm;
