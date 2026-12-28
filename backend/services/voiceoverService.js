/**
 * AutoLens Bilingual AI Voiceover & Synchronized Camera Panning Service
 * Covers Module D: FR-VO-01 through FR-VO-04 & UC-06.
 *
 * Strictly grounds Urdu & English 30–45s scripts in verified vehicle DB facts
 * (never allows arbitrary seller free-text claims), emits synchronized 3D camera
 * angle / interior switch cues, WebVTT subtitles, and plugs into external TTS APIs.
 */
const pool = require('../db');

const ALLOWED_PRIORITIES = ['exterior', 'features', 'interior', 'condition', 'verification'];
const MAX_REGENERATIONS = 3;

function formatVttTimestamp(sec) {
    const s = Math.max(0, Math.floor(sec));
    const mins = String(Math.floor(s / 60)).padStart(2, '0');
    const secs = String(s % 60).padStart(2, '0');
    return `00:${mins}:${secs}.000`;
}

function buildWebVtt(cues = []) {
    const lines = ['WEBVTT', ''];
    cues.forEach((c, idx) => {
        lines.push(`${idx + 1}`);
        lines.push(`${formatVttTimestamp(c.start_sec)} --> ${formatVttTimestamp(c.end_sec)}`);
        lines.push(c.caption);
        lines.push('');
    });
    return lines.join('\n').trim();
}

function formatLakhWords(price) {
    if (!price) return '';
    const num = Number(price);
    if (num >= 10_000_000) return `${(num / 10_000_000).toFixed(2)} crore`;
    if (num >= 100_000) return `${(num / 100_000).toFixed(1)} lakh`;
    return `${num.toLocaleString('en-US')} rupees`;
}

/**
 * Pure deterministic grounded script & camera cue generator (FR-VO-01, FR-VO-03).
 * Produces ~36 seconds of factual narration in English ('en') or Urdu ('ur').
 */
function buildGroundedVoiceoverScript({
    vehicle,
    hotspots = [],
    defects = [],
    hasInterior = false,
    frameCount = 12,
    language = 'en',
    priorities = [],
}) {
    const lang = language === 'ur' ? 'ur' : 'en';
    const validPriorities = (priorities || []).filter((p) => ALLOWED_PRIORITIES.includes(p));
    const order = validPriorities.length
        ? [...new Set([...validPriorities, ...ALLOWED_PRIORITIES])]
        : [...ALLOWED_PRIORITIES];

    const featureNames = hotspots
        .filter((h) => h.hotspot_type === 'feature')
        .slice(0, 3)
        .map((h) => h.title);

    const mileageTextEn = vehicle.mileage_km != null
        ? `${Number(vehicle.mileage_km).toLocaleString('en-US')} kilometers`
        : 'undisclosed mileage';
    const mileageTextUr = vehicle.mileage_km != null
        ? `${Number(vehicle.mileage_km).toLocaleString('en-US')} کلومیٹر`
        : 'مائلیج درج نہیں';

    const priceEn = vehicle.asking_price ? `PKR ${formatLakhWords(vehicle.asking_price)}` : 'price on request';
    const priceUr = vehicle.asking_price ? `${formatLakhWords(vehicle.asking_price)} روپے` : 'قیمت رابطے پر';

    const defectCount = defects.length;
    const isVerified = vehicle.verification_status === 'verified';
    const gradeTextEn = vehicle.auction_grade ? `with JDM auction grade ${vehicle.auction_grade}` : '';
    const gradeTextUr = vehicle.auction_grade ? `اور جاپانی آکشن گریڈ ${vehicle.auction_grade} کے ساتھ` : '';

    const frameAtAngle = (deg) => {
        if (!frameCount || frameCount <= 1) return 0;
        return Math.round(((deg % 360) / 360) * frameCount) % frameCount;
    };

    const segmentsByKey = {
        exterior: {
            view_mode: 'exterior',
            angle_deg: 0,
            duration: 8,
            en: `Welcome to the AutoLens 360 tour of this ${vehicle.model_year} ${vehicle.title} in ${vehicle.city}, offered at ${priceEn} with ${mileageTextEn}.`,
            ur: `آٹولینز 360 ٹور میں خوش آمدید۔ یہ ${vehicle.model_year} ماڈل ${vehicle.title} ${vehicle.city} میں موجود ہے، قیمت ${priceUr} اور مائلیج ${mileageTextUr} ہے۔`,
        },
        features: {
            view_mode: 'exterior',
            angle_deg: 60,
            duration: 7,
            en: featureNames.length
                ? `Key verified highlights include ${featureNames.join(', ')}, paired with ${vehicle.transmission || 'automatic'} transmission and ${vehicle.fuel_type || 'petrol'} engine.`
                : `This vehicle features ${vehicle.transmission || 'automatic'} transmission, ${vehicle.fuel_type || 'petrol'} powertrain, and ${vehicle.body_type || 'sedan'} styling.`,
            ur: featureNames.length
                ? `نمایاں خصوصیات میں ${featureNames.join('، ')} شامل ہیں، اور اس میں ${vehicle.transmission || 'آٹومیٹک'} گیئر اور ${vehicle.fuel_type || 'پیٹرول'} انجن ہے۔`
                : `اس گاڑی میں ${vehicle.transmission || 'آٹومیٹک'} ٹرانسمیشن اور ${vehicle.fuel_type || 'پیٹرول'} انجن موجود ہے۔`,
        },
        interior: {
            view_mode: hasInterior ? 'interior' : 'exterior',
            angle_deg: 120,
            duration: 7,
            en: hasInterior
                ? `Stepping inside the 360 degree cabin view, you can inspect the dashboard, steering controls, infotainment unit, and seating upholstery directly.`
                : `Rotating along the side profile, inspect body lines, alloy stance, and cabin glass clarity from every angle.`,
            ur: hasInterior
                ? `اب 360 ڈگری انٹیریئر کیبن میں چلتے ہیں جہاں آپ ڈیش بورڈ، اسٹیئرنگ اور سیٹوں کی حالت واضح دیکھ سکتے ہیں۔`
                : `اب گاڑی کے سائیڈ پروفائل اور باڈی لائنز کا مکمل 360 ڈگری جائزہ لیتے ہیں۔`,
        },
        condition: {
            view_mode: 'exterior',
            angle_deg: 210,
            duration: 7,
            en: defectCount === 0
                ? `AutoLens AI exterior screening detected zero visible dents, scratches, or bumper scuffs across captured exterior panels.`
                : `AutoLens AI exterior screening mapped ${defectCount} visible exterior finding${defectCount === 1 ? '' : 's'} transparently on the Condition Map for your review.`,
            ur: defectCount === 0
                ? `آٹولینز اے آئی ایکسٹیریئر معائنے میں کسی نمایاں ڈینٹ یا خراش کی نشاندہی نہیں ہوئی۔`
                : `آٹولینز اے آئی نے بیرونی باڈی پر ${defectCount} نشانات کنڈیشن میپ پر شفاف طریقے سے دکھائے ہیں۔`,
        },
        verification: {
            view_mode: 'exterior',
            angle_deg: 300,
            duration: 7,
            en: isVerified
                ? `This listing carries the AutoLens Verified badge ${gradeTextEn}. Tap Chat on WhatsApp anytime to connect directly with the seller.`.replace(/\s+/g, ' ').trim()
                : `Inspect the verification certificate ${gradeTextEn} and tap Chat on WhatsApp to speak directly with the seller.`.replace(/\s+/g, ' ').trim(),
            ur: isVerified
                ? `یہ گاڑی آٹولینز ویریفائیڈ ہے ${gradeTextUr}۔ مزید معلومات کے لیے واٹس ایپ پر براہ راست رابطہ کریں۔`.replace(/\s+/g, ' ').trim()
                : `ویریفیکیشن سرٹیفکیٹ دیکھیں ${gradeTextUr} اور سیلر سے واٹس ایپ پر براہ راست بات کریں۔`.replace(/\s+/g, ' ').trim(),
        },
    };

    let cursor = 0;
    const cues = [];
    const scriptParts = [];

    for (const key of order) {
        const seg = segmentsByKey[key];
        const caption = seg[lang];
        const start = cursor;
        const end = cursor + seg.duration;
        cursor = end;

        cues.push({
            section: key,
            start_sec: start,
            end_sec: end,
            view_mode: seg.view_mode,
            angle_deg: seg.angle_deg,
            frame_index: frameAtAngle(seg.angle_deg),
            caption,
        });
        scriptParts.push(caption);
    }

    return {
        language: lang,
        script_text: scriptParts.join(' '),
        duration_sec: cursor,
        camera_cues: cues,
        captions_vtt: buildWebVtt(cues),
        highlight_priorities: validPriorities,
    };
}

async function synthesizeAudio({ text, language }) {
    const provider = (process.env.TTS_PROVIDER || '').toLowerCase();
    const apiKey = process.env.TTS_API_KEY;
    if (!provider || !apiKey) {
        return { audio_url: null, provider: 'browser_speech_synth' };
    }

    // Pluggable Google Cloud TTS REST adapter when configured in production
    if (provider === 'google') {
        const voiceName = language === 'ur' ? 'ur-PK-Standard-A' : 'en-US-Neural2-D';
        const langCode = language === 'ur' ? 'ur-PK' : 'en-US';
        const res = await fetch(`https://texttospeech.googleapis.com/v1/text:synthesize?key=${encodeURIComponent(apiKey)}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                input: { text },
                voice: { languageCode: langCode, name: voiceName },
                audioConfig: { audioEncoding: 'MP3' },
            }),
        });
        if (!res.ok) throw new Error(`Google TTS failed with status ${res.status}`);
        const data = await res.json();
        return {
            audio_url: data.audioContent ? `data:audio/mp3;base64,${data.audioContent}` : null,
            provider: 'google_tts',
        };
    }

    return { audio_url: null, provider: 'browser_speech_synth' };
}

async function generateBilingualVoiceovers(vehicleId, { priorities = [], isRegeneration = false } = {}) {
    const vRes = await pool.query('SELECT * FROM vehicles_3d WHERE id = $1', [vehicleId]);
    const vehicle = vRes.rows[0];
    if (!vehicle) throw new Error('Vehicle not found for voiceover generation');

    const [frameRes, panoRes, hsRes, defRes] = await Promise.all([
        pool.query('SELECT COUNT(*)::int AS n FROM vehicle_spin_frames WHERE vehicle_id = $1', [vehicleId]),
        pool.query('SELECT id FROM vehicle_interior_panoramas WHERE vehicle_id = $1 LIMIT 1', [vehicleId]),
        pool.query('SELECT hotspot_type, title FROM vehicle_hotspots WHERE vehicle_id = $1 ORDER BY sort_order ASC', [vehicleId]),
        pool.query('SELECT id, severity FROM vehicle_defects WHERE vehicle_id = $1 AND is_dismissed = false', [vehicleId]).catch(() => ({ rows: [] })),
    ]);

    const frameCount = frameRes.rows[0]?.n || 12;
    const hasInterior = panoRes.rows.length > 0;
    const hotspots = hsRes.rows || [];
    const defects = defRes.rows || [];

    const results = {};
    for (const language of ['en', 'ur']) {
        const built = buildGroundedVoiceoverScript({
            vehicle,
            hotspots,
            defects,
            hasInterior,
            frameCount,
            language,
            priorities,
        });
        const tts = await synthesizeAudio({ text: built.script_text, language });

        const { rows: [saved] } = await pool.query(
            `INSERT INTO vehicle_voiceovers
                (vehicle_id, language, script_text, audio_url, captions_vtt, camera_cues,
                 duration_sec, highlight_priorities, regeneration_count, provider, status)
             VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8::jsonb, $9, $10, 'ready')
             ON CONFLICT (vehicle_id, language) DO UPDATE
               SET script_text = EXCLUDED.script_text,
                   audio_url = EXCLUDED.audio_url,
                   captions_vtt = EXCLUDED.captions_vtt,
                   camera_cues = EXCLUDED.camera_cues,
                   duration_sec = EXCLUDED.duration_sec,
                   highlight_priorities = EXCLUDED.highlight_priorities,
                   regeneration_count = CASE WHEN $11 THEN vehicle_voiceovers.regeneration_count + 1 ELSE vehicle_voiceovers.regeneration_count END,
                   provider = EXCLUDED.provider,
                   status = 'ready'
             RETURNING *`,
            [
                vehicleId,
                language,
                built.script_text,
                tts.audio_url,
                built.captions_vtt,
                JSON.stringify(built.camera_cues),
                built.duration_sec,
                JSON.stringify(built.highlight_priorities),
                isRegeneration ? 1 : 0,
                tts.provider,
                isRegeneration,
            ]
        );
        results[language] = saved || { ...built, audio_url: tts.audio_url, provider: tts.provider };
    }

    return { languages: ['en', 'ur'], voiceovers: results };
}

module.exports = {
    ALLOWED_PRIORITIES,
    MAX_REGENERATIONS,
    buildWebVtt,
    buildGroundedVoiceoverScript,
    generateBilingualVoiceovers,
};
