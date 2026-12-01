// Recently viewed cars, kept on this device only (no account needed).
const KEY = 'dd_recent_cars';
const MAX = 8;

export function getRecentCars() {
    try {
        const list = JSON.parse(localStorage.getItem(KEY) || '[]');
        return Array.isArray(list) ? list.filter((s) => typeof s === 'string' && /^[a-z0-9-]+$/.test(s)).slice(0, MAX) : [];
    } catch {
        return [];
    }
}

export function recordRecentCar(slug) {
    if (!slug) return;
    try {
        localStorage.setItem(KEY, JSON.stringify([slug, ...getRecentCars().filter((s) => s !== slug)].slice(0, MAX)));
    } catch {
        // Storage full or disabled — recently viewed is a convenience, so ignore.
    }
}

export function clearRecentCars() {
    try { localStorage.removeItem(KEY); } catch { /* ignore */ }
}
