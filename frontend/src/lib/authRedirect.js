const AUTH_PATH_PREFIXES = ['/login', '/admin/login', '/signup', '/forgot-password', '/reset-password'];

const DEALER_PORTAL_PATHS = new Set([
    '/dealer',
    '/dealer/onboarding',
    '/dealer/dashboard',
    '/dealer/inventory',
    '/dealer/offers',
    '/dealer/leads',
    '/dealer/analytics',
    '/dealer/team',
    '/dealer/profile',
]);

/**
 * Role-aware post-authentication destination:
 *  - Normal users (buyer / seller) land directly on the Marketplace (/cars) with no dashboard
 *  - Dealers land on /dealer/dashboard
 *  - Platform Admins land on /admin/dashboard
 */
export function getDefaultHome(user) {
    if (user?.user_type === 'dealer') return '/dealer/dashboard';
    if (user?.user_type === 'admin') return '/admin/dashboard';
    return '/cars';
}

/**
 * Ensures post-auth redirects stay inside the app and never loop back onto auth pages.
 * Blocks protocol-relative URLs (//evil.com), external URLs (https://...), backslashes,
 * and control characters.
 */
export function getSafeRedirect(raw, fallback = '/cars') {
    if (typeof raw !== 'string') return fallback;
    const trimmed = raw.trim();
    if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.includes('\\')) {
        return fallback;
    }
    if (/[\r\n\t]/.test(trimmed)) return fallback;

    const pathname = trimmed.split(/[?#]/)[0].toLowerCase();
    if (AUTH_PATH_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`))) {
        return fallback;
    }
    return trimmed;
}

/**
 * Checks whether a safe internal redirect path is allowed for the signed-in user's role,
 * preventing cross-role bounce chains (e.g., buyer redirected to /admin/dashboard or /dealer/dashboard).
 */
export function getRoleSafeRedirect(raw, user) {
    const home = getDefaultHome(user);
    const safe = getSafeRedirect(raw, '');
    if (!safe) return home;

    const pathname = safe.split(/[?#]/)[0].toLowerCase().replace(/\/+$/, '') || '/';
    const role = user?.user_type;

    if (role === 'admin') {
        if (pathname.startsWith('/admin') && pathname !== '/admin/login') return safe;
        return '/admin/dashboard';
    }

    // Non-admins can never land in the Admin Console
    if (pathname === '/admin' || pathname.startsWith('/admin/')) return home;

    if (role === 'dealer') {
        if (pathname === '/buyer' || pathname.startsWith('/buyer/')) return home;
        return safe;
    }

    // Buyers & sellers cannot land in the Dealer Portal, though public /dealer/:slug storefronts ARE allowed
    if (DEALER_PORTAL_PATHS.has(pathname)) return home;
    return safe;
}

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function getPasswordStrength(pwd) {
    let score = 0;
    if (pwd.length >= 6) score++;
    if (pwd.length >= 10) score++;
    if (/[A-Z]/.test(pwd)) score++;
    if (/\d/.test(pwd)) score++;
    if (/[^A-Za-z0-9]/.test(pwd)) score++;
    return score;
}

export const PASSWORD_STRENGTH_LABELS = ['', 'Weak', 'Fair', 'Good', 'Strong', 'Very Strong'];
export const PASSWORD_STRENGTH_COLORS = ['', '#B42318', '#9A5B13', '#6E7F3E', '#2D6A4F', '#183D35'];
