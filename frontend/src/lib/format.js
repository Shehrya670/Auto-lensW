const pkr = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });

/** "PKR 6,700,000". Returns `fallback` for null/undefined so missing values are never shown as 0. */
export function formatPKR(value, fallback = 'Not provided') {
    if (value === null || value === undefined || Number.isNaN(Number(value))) return fallback;
    return `PKR ${pkr.format(Number(value))}`;
}

/** Pakistani shorthand: 6,700,000 → "67 lakh", 11,200,000 → "1.12 crore". */
export function formatLakh(value) {
    if (value === null || value === undefined) return '';
    const n = Number(value);
    if (n >= 10_000_000) return `${(n / 10_000_000).toFixed(2).replace(/\.?0+$/, '')} crore`;
    if (n >= 100_000) return `${(n / 100_000).toFixed(1).replace(/\.0$/, '')} lakh`;
    return pkr.format(n);
}

export function formatDays(days) {
    if (days === null || days === undefined) return 'Not stated';
    if (days === 0) return 'Immediate';
    return `${days} day${days === 1 ? '' : 's'}`;
}

const TRANSMISSION_LABELS = { manual: 'Manual', automatic: 'Automatic', cvt: 'CVT', dct: 'DCT' };
const FUEL_LABELS = { petrol: 'Petrol', diesel: 'Diesel', hybrid: 'Hybrid', phev: 'Plug-in hybrid', electric: 'Electric' };
const AVAILABILITY_LABELS = { in_stock: 'In stock', incoming: 'Arriving soon', on_order: 'On order', unavailable: 'Unavailable' };

export const transmissionLabel = (t) => TRANSMISSION_LABELS[t] || t || '—';
export const fuelLabel = (f) => FUEL_LABELS[f] || f || '—';
export const availabilityLabel = (a) => AVAILABILITY_LABELS[a] || 'Not stated';

export const FACTOR_LABELS = {
    cost: 'Total cost',
    availability: 'Availability',
    delivery: 'Delivery',
    reliability: 'Dealer reliability',
    flexibility: 'Booking terms',
};
