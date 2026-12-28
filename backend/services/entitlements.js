/**
 * Centralized Free-Launch / Subscription Entitlements Helper (AutoLens v2.0).
 *
 * FREE_LAUNCH_MODE defaults to `true` during launch/FYP so all dealership
 * seats, white-label branding, and 3D features are unlocked free while keeping
 * `dealer_subscriptions` schema ready for future monetization.
 */
function isFreeLaunchMode() {
    if (process.env.FREE_LAUNCH_MODE !== undefined && process.env.FREE_LAUNCH_MODE !== '') {
        const raw = String(process.env.FREE_LAUNCH_MODE).trim().toLowerCase();
        return raw !== 'false' && raw !== '0' && raw !== 'no';
    }
    return process.env.NODE_ENV !== 'test';
}

const TIER_DEFAULTS = {
    starter: { tier: 'starter', seat_limit: 2, monthly_scan_quota: 15, white_label_enabled: false, branded_plate_enabled: false },
    pro: { tier: 'pro', seat_limit: 5, monthly_scan_quota: 60, white_label_enabled: true, branded_plate_enabled: true },
    enterprise: { tier: 'enterprise', seat_limit: 20, monthly_scan_quota: 250, white_label_enabled: true, branded_plate_enabled: true },
};

function resolveEntitlements(sub) {
    if (isFreeLaunchMode()) {
        return {
            tier: sub?.tier || 'free_launch',
            seat_limit: Math.max(20, Number(sub?.seat_limit || 20)),
            monthly_scan_quota: Math.max(250, Number(sub?.monthly_scan_quota || 250)),
            white_label_enabled: true,
            branded_plate_enabled: true,
            free_launch_mode: true,
            expires_at: null,
            is_expired: false,
        };
    }

    if (!sub) return { ...TIER_DEFAULTS.starter, free_launch_mode: false, is_expired: false };
    const expired = Boolean(sub.expires_at && new Date(sub.expires_at).getTime() <= Date.now());
    if (expired) {
        return {
            ...TIER_DEFAULTS.starter,
            original_tier: sub.tier,
            free_launch_mode: false,
            is_expired: true,
        };
    }
    const base = TIER_DEFAULTS[sub.tier] || TIER_DEFAULTS.starter;
    return {
        tier: base.tier,
        seat_limit: Number(sub.seat_limit || base.seat_limit),
        monthly_scan_quota: Number(sub.monthly_scan_quota || base.monthly_scan_quota),
        white_label_enabled: Boolean(sub.white_label_enabled && base.white_label_enabled),
        branded_plate_enabled: Boolean(sub.white_label_enabled && base.branded_plate_enabled),
        free_launch_mode: false,
        expires_at: sub.expires_at || null,
        is_expired: false,
    };
}

module.exports = { isFreeLaunchMode, TIER_DEFAULTS, resolveEntitlements };
