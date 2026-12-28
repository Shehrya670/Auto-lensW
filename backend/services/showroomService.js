/**
 * Business logic for the AutoLens Zero-App 3D Showroom Link (/car/:slug).
 */
const repo = require('./showroomRepository');
const { getClientBaseUrl } = require('./emailService');
const { CONDITION_DISCLAIMER } = require('./cvService');
const { buildGroundedVoiceoverScript } = require('./voiceoverService');
const { computePriceBenchmark } = require('./priceBenchmark');
const { generateQrDataUrl } = require('./qrPdfService');

const TELEMETRY_SOURCES = ['whatsapp', 'marketplace', 'storefront', 'embed', 'direct'];
const TELEMETRY_EVENTS = [
    'view',
    'dwell',
    'interior_toggle',
    'hotspot_click',
    'voiceover_play',
    'whatsapp_click',
    'call_click',
    'inquiry',
    'mode_3d_loaded',
    'mode_3d_fallback',
    'mode_3d_toggle',
];

const DEFAULT_3D_CAMERA = {
    position: [0.0, 1.35, 4.6],
    target: [0.0, 0.72, 0.0],
    fov: 38,
    minDistance: 1.6,
    maxDistance: 9.0,
    minPolarAngle: 0.26,
    maxPolarAngle: 1.5,
};

function escapeHtml(str) {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function formatPKR(amount) {
    if (amount === null || amount === undefined) return 'Price on request';
    return `PKR ${Number(amount).toLocaleString('en-US')}`;
}

/**
 * Normalises Pakistani / international numbers into digits suitable for https://wa.me/<digits>.
 * e.g. "0300 1234567" -> "923001234567", "+92-300-1234567" -> "923001234567".
 */
function toWhatsAppDigits(raw) {
    if (!raw || typeof raw !== 'string') return null;
    const digits = raw.replace(/\D/g, '');
    if (!digits) return null;
    if (digits.startsWith('03') && digits.length === 11) return `92${digits.slice(1)}`;
    if (digits.startsWith('00')) return digits.slice(2);
    if (digits.length >= 10 && digits.length <= 15) return digits;
    return null;
}

function buildWhatsAppUrl({ phone, title, askingPrice, city, showroomUrl }) {
    const digits = toWhatsAppDigits(phone);
    if (!digits) return null;
    const msg = [
        `Assalam-o-Alaikum, I saw your ${title} (${formatPKR(askingPrice)}) in ${city} on AutoLens.`,
        `3D Showroom: ${showroomUrl}`,
        'Is it still available?',
    ].join('\n');
    return `https://wa.me/${digits}?text=${encodeURIComponent(msg)}`;
}

function buildShareKit(vehicle, heroImage) {
    const base = getClientBaseUrl();
    const showroomUrl = `${base}/car/${vehicle.slug}`;
    const embedUrl = `${base}/embed/car/${vehicle.slug}`;
    const ogUrl = `${base}/api/showroom/${vehicle.slug}/og`;
    const priceText = formatPKR(vehicle.asking_price);
    const verifiedTag = vehicle.verification_status === 'verified' ? ' [AutoLens Verified]' : '';
    const ogTitle = `${vehicle.title}${verifiedTag} — ${priceText}`;
    const ogDesc = [
        `Inspect this ${vehicle.model_year} ${vehicle.make} ${vehicle.model} in interactive 360° on AutoLens.`,
        vehicle.city ? `City: ${vehicle.city}.` : '',
        vehicle.mileage_km != null ? `Mileage: ${Number(vehicle.mileage_km).toLocaleString('en-US')} km.` : '',
        vehicle.auction_grade ? `Auction Grade: ${vehicle.auction_grade}.` : '',
    ].filter(Boolean).join(' ');

    const whatsappShareText = `${vehicle.title} (${priceText}, ${vehicle.city}) — Inspect in 360°:\n${showroomUrl}`;

    return {
        showroom_url: showroomUrl,
        og_url: ogUrl,
        embed_url: embedUrl,
        embed_iframe: `<iframe src="${embedUrl}" title="${escapeHtml(vehicle.title)} 360° Showroom" width="100%" height="560" style="border:0;border-radius:12px;" loading="lazy" allowfullscreen></iframe>`,
        whatsapp_share_url: `https://wa.me/?text=${encodeURIComponent(whatsappShareText)}`,
        whatsapp_share_text: whatsappShareText,
        og: {
            title: ogTitle,
            description: ogDesc,
            image: heroImage || `${base}/images/hero-cars.jpg`,
            url: showroomUrl,
        },
    };
}

function buildAvailabilityState(vehicle) {
    if (vehicle.status === 'sold') {
        return {
            is_available: false,
            status: 'sold',
            banner_title: 'This vehicle has been sold',
            banner_message: 'You can still inspect the archived 360° showroom below, or explore similar available 3D vehicles in your city.',
        };
    }
    if (vehicle.status === 'reserved') {
        return {
            is_available: false,
            status: 'reserved',
            banner_title: 'This vehicle is currently reserved',
            banner_message: 'A buyer has placed a hold on this vehicle. Direct WhatsApp inquiries are paused while reserved.',
        };
    }
    return {
        is_available: true,
        status: 'published',
        banner_title: null,
        banner_message: null,
    };
}

async function getShowroomDetail(slug) {
    const vehicle = await repo.getShowroomVehicleBySlug(slug);
    if (!vehicle) return null;

    const [frames, interior, hotspots, defects, storedVoiceovers, model3d, similar, comps] = await Promise.all([
        repo.getSpinFrames(vehicle.id),
        repo.getInteriorPanorama(vehicle.id),
        repo.getHotspots(vehicle.id),
        repo.getVehicleDefects(vehicle.id),
        repo.getVehicleVoiceovers(vehicle.id),
        repo.getVehicle3DModel(vehicle.id),
        repo.getSimilarVehicles(vehicle, 4),
        repo.getComparableVehicles ? repo.getComparableVehicles(vehicle) : Promise.resolve([]),
    ]);

    repo.incrementViewCount(vehicle.id).catch(() => {});

    const resolvedFrames = frames.map((f) => ({
        id: f.id,
        frame_index: f.frame_index,
        angle_deg: f.angle_deg,
        display_url: f.studio_url || f.masked_url || f.preview_url,
        preview_url: f.preview_url,
        high_res_url: f.high_res_url || f.studio_url || f.masked_url || f.preview_url,
        has_plate_mask: Boolean(f.masked_url),
        has_studio_bg: Boolean(f.studio_url),
    }));

    const heroImage = resolvedFrames[0]?.display_url || null;
    const share = buildShareKit(vehicle, heroImage);
    share.qr_data_url = await generateQrDataUrl(share.showroom_url);
    share.windshield_qr_pdf_url = `/showroom/${vehicle.slug}/windshield-qr.pdf`;
    const priceBenchmark = computePriceBenchmark({
        subjectVehicle: vehicle,
        comparableVehicles: comps,
    });
    const availability = buildAvailabilityState(vehicle);

    const isDemo = Boolean(vehicle.is_demo || vehicle.dealer_is_demo);
    const phonePrivate = Boolean(vehicle.phone_privacy);
    const rawWa = vehicle.whatsapp_number || vehicle.dealer_phone || vehicle.owner_whatsapp || vehicle.owner_phone || null;
    const rawCall = vehicle.contact_phone || vehicle.dealer_phone || vehicle.owner_phone || null;

    // Never expose demo placeholder numbers OR sellers who enabled Phone Privacy Mode.
    const whatsappUrl =
        availability.is_available && !isDemo && !phonePrivate
            ? buildWhatsAppUrl({
                  phone: rawWa,
                  title: vehicle.title,
                  askingPrice: vehicle.asking_price,
                  city: vehicle.city,
                  showroomUrl: share.showroom_url,
              })
            : null;

    const features = hotspots.filter((h) => h.hotspot_type === 'feature');
    const proofShots = hotspots.filter((h) => h.hotspot_type === 'proof_shot');

    const voiceovers =
        storedVoiceovers && (storedVoiceovers.en || storedVoiceovers.ur)
            ? storedVoiceovers
            : {
                  en: {
                      ...buildGroundedVoiceoverScript({
                          vehicle,
                          hotspots,
                          defects,
                          hasInterior: Boolean(interior),
                          frameCount: resolvedFrames.length || 12,
                          language: 'en',
                      }),
                      audio_url: null,
                      provider: 'browser_speech_synth',
                  },
                  ur: {
                      ...buildGroundedVoiceoverScript({
                          vehicle,
                          hotspots,
                          defects,
                          hasInterior: Boolean(interior),
                          frameCount: resolvedFrames.length || 12,
                          language: 'ur',
                      }),
                      audio_url: null,
                      provider: 'browser_speech_synth',
                  },
              };

    return {
        vehicle: {
            id: vehicle.id,
            slug: vehicle.slug,
            title: vehicle.title,
            make: vehicle.make,
            model: vehicle.model,
            variant_name: vehicle.variant_name,
            model_year: vehicle.model_year,
            body_type: vehicle.body_type,
            city: vehicle.city,
            registration_city: vehicle.registration_city,
            registration_status: vehicle.registration_status,
            asking_price: vehicle.asking_price,
            mileage_km: vehicle.mileage_km,
            transmission: vehicle.transmission,
            fuel_type: vehicle.fuel_type,
            exterior_color: vehicle.exterior_color,
            engine_cc: vehicle.engine_cc,
            description: vehicle.description,
            auction_grade: vehicle.auction_grade,
            status: vehicle.status,
            verification_status: vehicle.verification_status,
            verification_summary: vehicle.verification_summary || {},
            phone_privacy: phonePrivate,
            open_to_exchange: Boolean(vehicle.open_to_exchange),
            is_fixed_price: Boolean(vehicle.is_fixed_price),
            warranty_badge: vehicle.warranty_badge || null,
            return_window_days: vehicle.return_window_days !== null && vehicle.return_window_days !== undefined ? Number(vehicle.return_window_days) : null,
            usage_declaration: vehicle.usage_declaration || 'personal_family',
            owner_count: vehicle.owner_count !== null && vehicle.owner_count !== undefined ? Number(vehicle.owner_count) : null,
            inspection_score: vehicle.inspection_score !== null && vehicle.inspection_score !== undefined ? Number(vehicle.inspection_score) : null,
            paint_map_json: vehicle.paint_map_json || {},
            hybrid_soh_pct: vehicle.hybrid_soh_pct !== null && vehicle.hybrid_soh_pct !== undefined ? Number(vehicle.hybrid_soh_pct) : null,
            engine_audio_url: vehicle.engine_audio_url || null,
            days_on_market: vehicle.published_at ? Math.max(0, Math.floor((Date.now() - new Date(vehicle.published_at).getTime()) / 86400000)) : 0,
            is_demo: isDemo,
            view_count: vehicle.view_count + 1,
            created_at: vehicle.created_at,
            updated_at: vehicle.updated_at,
        },
        availability,
        media: {
            frame_count: resolvedFrames.length,
            frames: resolvedFrames,
            interior: interior
                ? {
                      panorama_url: interior.panorama_url,
                      preview_url: interior.preview_url || interior.panorama_url,
                      default_yaw: interior.default_yaw,
                      default_pitch: interior.default_pitch,
                  }
                : null,
        },
        model_3d:
            model3d && model3d.status === 'ready' && (model3d.splat_url || model3d.splat_preview_url)
                ? {
                      available: true,
                      engine: model3d.engine || 'gsplat_spz',
                      status: model3d.status,
                      splat_url: model3d.splat_url || model3d.splat_preview_url,
                      splat_preview_url: model3d.splat_preview_url || model3d.splat_url,
                      point_count: model3d.point_count !== null && model3d.point_count !== undefined ? Number(model3d.point_count) : null,
                      file_size_bytes: model3d.file_size_bytes !== null && model3d.file_size_bytes !== undefined ? Number(model3d.file_size_bytes) : null,
                      preview_size_bytes: model3d.preview_size_bytes !== null && model3d.preview_size_bytes !== undefined ? Number(model3d.preview_size_bytes) : null,
                      quality_psnr: model3d.quality_psnr !== null && model3d.quality_psnr !== undefined ? Number(model3d.quality_psnr) : null,
                      default_camera: model3d.default_camera_json || DEFAULT_3D_CAMERA,
                      bounds: model3d.bounds_json || null,
                  }
                : {
                      available: false,
                      engine: model3d?.engine || 'gsplat_spz',
                      status: model3d?.status || 'unavailable',
                      splat_url: null,
                      splat_preview_url: null,
                      default_camera: model3d?.default_camera_json || DEFAULT_3D_CAMERA,
                      bounds: null,
                  },
        hotspots: {
            features,
            proof_shots: proofShots,
            all: hotspots,
        },
        condition: {
            defect_count: defects.length,
            defects,
            summary_by_severity: {
                minor: defects.filter((d) => d.severity === 'minor').length,
                moderate: defects.filter((d) => d.severity === 'moderate').length,
                major: defects.filter((d) => d.severity === 'major').length,
            },
            trim_verification: {
                status: vehicle.trim_verification_status || 'pending',
                predicted_variant: vehicle.cv_predicted_variant || null,
                confidence: vehicle.cv_trim_confidence !== null && vehicle.cv_trim_confidence !== undefined
                    ? Number(vehicle.cv_trim_confidence)
                    : null,
            },
            disclaimer: CONDITION_DISCLAIMER,
        },
        voiceovers,
        seller: vehicle.dealer_record_id
            ? {
                  user_id: vehicle.owner_user_id,
                  type: 'dealer',
                  name: vehicle.dealer_name,
                  slug: vehicle.dealer_slug,
                  city: vehicle.dealer_city,
                  address: vehicle.dealer_address,
                  dealership_type: vehicle.dealership_type,
                  verification_status: vehicle.dealer_verification_status,
                  is_demo: Boolean(vehicle.dealer_is_demo),
                  white_label: vehicle.dealer_white_label || null,
              }
            : {
                  user_id: vehicle.owner_user_id,
                  type: 'individual',
                  name: vehicle.seller_name,
                  city: vehicle.city,
                  is_demo: isDemo,
              },
        contact: {
            can_whatsapp: Boolean(whatsappUrl),
            whatsapp_url: whatsappUrl,
            phone: availability.is_available && !isDemo && !phonePrivate ? rawCall : null,
            phone_hidden_by_privacy: phonePrivate,
            demo_contact_hidden: isDemo,
        },
        price_benchmark: priceBenchmark,
        share,
        similar,
    };
}

function renderOgHtml(detail) {
    const { og } = detail.share;
    const title = escapeHtml(og.title);
    const desc = escapeHtml(og.description);
    const image = escapeHtml(og.image);
    const url = escapeHtml(og.url);
    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${title}</title>
  <meta name="description" content="${desc}" />
  <meta property="og:type" content="website" />
  <meta property="og:site_name" content="AutoLens" />
  <meta property="og:title" content="${title}" />
  <meta property="og:description" content="${desc}" />
  <meta property="og:image" content="${image}" />
  <meta property="og:url" content="${url}" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${title}" />
  <meta name="twitter:description" content="${desc}" />
  <meta name="twitter:image" content="${image}" />
  <meta http-equiv="refresh" content="0;url=${url}" />
</head>
<body>
  <p>Opening AutoLens 3D Showroom: <a href="${url}">${title}</a></p>
</body>
</html>`;
}

async function logTelemetry(slug, payload) {
    const vehicle = await repo.getShowroomVehicleBySlug(slug);
    if (!vehicle) return null;
    await repo.recordTelemetryEvent({
        vehicleId: vehicle.id,
        sessionHash: payload.session_hash,
        source: payload.source || 'direct',
        eventType: payload.event_type,
        hotspotId: payload.hotspot_id,
        durationSec: payload.duration_sec,
    });
    return { vehicle_id: vehicle.id };
}

module.exports = {
    TELEMETRY_SOURCES,
    TELEMETRY_EVENTS,
    toWhatsAppDigits,
    buildWhatsAppUrl,
    buildShareKit,
    getShowroomDetail,
    renderOgHtml,
    logTelemetry,
    listPublicShowrooms: repo.listPublicShowrooms,
};
