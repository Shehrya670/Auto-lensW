/**
 * AutoLens Public Dealership Virtual Showroom Microsite API — /api/dealers/:slug
 * Covers FR-B2B-05, FR-B2B-07 & UC-16.
 *
 * Strictly hides pending, rejected, and suspended dealerships (returns 404).
 * Enforces subscription entitlement check so expired or Starter tiers cleanly
 * fall back to standard AutoLens branding without broken assets.
 */
const express = require('express');
const { param, query } = require('express-validator');
const pool = require('../db');
const { validate } = require('../middleware/validate');
const { toWhatsAppDigits } = require('../services/showroomService');

const router = express.Router();

const TIER_DEFAULTS = {
    starter: { tier: 'starter', seat_limit: 2, monthly_scan_quota: 15, white_label_enabled: false, branded_plate_enabled: false },
    pro: { tier: 'pro', seat_limit: 5, monthly_scan_quota: 60, white_label_enabled: true, branded_plate_enabled: true },
    enterprise: { tier: 'enterprise', seat_limit: 20, monthly_scan_quota: 250, white_label_enabled: true, branded_plate_enabled: true },
};

function resolveDealerEntitlements(sub) {
    if (!sub) return { ...TIER_DEFAULTS.starter, is_expired: false };
    const expired = Boolean(sub.expires_at && new Date(sub.expires_at).getTime() <= Date.now());
    if (expired) {
        return {
            ...TIER_DEFAULTS.starter,
            original_tier: sub.tier,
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
        expires_at: sub.expires_at || null,
        is_expired: false,
    };
}

router.get(
    '/:slug',
    [
        param('slug').isString().trim().matches(/^[a-z0-9-]+$/).withMessage('Invalid dealership slug'),
        query('make').optional().isString().trim().isLength({ max: 60 }),
        query('body_type').optional().isString().trim().isLength({ max: 30 }),
        query('max_price').optional().isInt({ min: 1 }).toInt(),
    ],
    validate,
    async (req, res) => {
        const { rows } = await pool.query(
            `SELECT d.id, d.business_name, d.slug, d.description, d.phone, d.whatsapp_number,
                    d.address, d.city, d.dealership_type, d.verification_status, d.verified_at,
                    d.is_demo, d.logo_url, d.banner_url, d.map_lat, d.map_lng, d.business_hours,
                    d.branded_plate_url, d.studio_theme,
                    s.tier AS sub_tier, s.seat_limit, s.monthly_scan_quota,
                    s.white_label_enabled, s.expires_at AS sub_expires_at
             FROM dealers d
             LEFT JOIN dealer_subscriptions s ON s.dealer_id = d.id
             WHERE d.slug = $1`,
            [req.valid.slug]
        );

        const dealer = rows[0];
        // FR-B2B-07: Only verified dealerships get a public Virtual Showroom Microsite.
        if (!dealer || dealer.verification_status !== 'verified') {
            return res.status(404).json({ success: false, error: 'Verified dealership showroom not found' });
        }

        const entitlements = resolveDealerEntitlements(
            dealer.sub_tier
                ? {
                      tier: dealer.sub_tier,
                      seat_limit: dealer.seat_limit,
                      monthly_scan_quota: dealer.monthly_scan_quota,
                      white_label_enabled: dealer.white_label_enabled,
                      expires_at: dealer.sub_expires_at,
                  }
                : null
        );

        const where = [`v.dealer_id = $1`, `v.status = 'published'`];
        const params = [dealer.id];
        if (req.valid.make) {
            params.push(req.valid.make);
            where.push(`LOWER(v.make) = LOWER($${params.length})`);
        }
        if (req.valid.body_type) {
            params.push(req.valid.body_type);
            where.push(`v.body_type = $${params.length}`);
        }
        if (req.valid.max_price) {
            params.push(req.valid.max_price);
            where.push(`v.asking_price <= $${params.length}`);
        }

        const stockRes = await pool.query(
            `SELECT v.id, v.slug, v.title, v.make, v.model, v.variant_name, v.model_year,
                    v.body_type, v.city, v.asking_price, v.mileage_km, v.transmission, v.fuel_type,
                    v.auction_grade, v.verification_status, v.is_demo, v.view_count,
                    (SELECT COALESCE(f.studio_url, f.masked_url, f.preview_url)
                     FROM vehicle_spin_frames f WHERE f.vehicle_id = v.id
                     ORDER BY f.frame_index ASC LIMIT 1) AS hero_image,
                    (SELECT COUNT(*)::int FROM vehicle_spin_frames f WHERE f.vehicle_id = v.id) AS frame_count
             FROM vehicles_3d v
             WHERE ${where.join(' AND ')}
             ORDER BY v.created_at DESC
             LIMIT 48`,
            params
        );

        const waDigits = !dealer.is_demo ? toWhatsAppDigits(dealer.whatsapp_number || dealer.phone) : null;
        const mapUrl =
            dealer.map_lat != null && dealer.map_lng != null
                ? `https://www.google.com/maps?q=${Number(dealer.map_lat)},${Number(dealer.map_lng)}`
                : null;

        return res.json({
            success: true,
            dealer: {
                id: dealer.id,
                business_name: dealer.business_name,
                slug: dealer.slug,
                description: dealer.description,
                city: dealer.city,
                address: dealer.address,
                dealership_type: dealer.dealership_type,
                verification_status: dealer.verification_status,
                verified_at: dealer.verified_at,
                business_hours: dealer.business_hours || null,
                map_url: mapUrl,
                is_demo: Boolean(dealer.is_demo),
                whatsapp_url: waDigits
                    ? `https://wa.me/${waDigits}?text=${encodeURIComponent(`Assalam-o-Alaikum, I am browsing your AutoLens Virtual Showroom (${dealer.business_name}).`)}`
                    : null,
                phone: dealer.is_demo ? null : dealer.phone,
                // White-label branding cleanly stripped when tier downgraded or expired (FR-B2B-05)
                branding: entitlements.white_label_enabled
                    ? {
                          white_label_active: true,
                          logo_url: dealer.logo_url || null,
                          banner_url: dealer.banner_url || null,
                          studio_theme: dealer.studio_theme || 'autolens_forest',
                      }
                    : {
                          white_label_active: false,
                          logo_url: null,
                          banner_url: null,
                          studio_theme: 'autolens_forest',
                      },
            },
            inventory: (stockRes.rows || []).map((v) => ({
                ...v,
                asking_price: Number(v.asking_price),
                mileage_km: v.mileage_km != null ? Number(v.mileage_km) : null,
            })),
        });
    }
);

module.exports = { storefrontRouter: router, resolveDealerEntitlements, TIER_DEFAULTS };
