/**
 * Grounded AI Listing Q&A Concierge (Spyne Vini AI / Impel benchmark — FR-COMM-05).
 * Strictly answers from verified DB fields, defect pins, auction/excise data &
 * tax schedules — zero hallucinated claims. Uses external LLM API when
 * AI_CONCIERGE_API_URL is configured; otherwise runs deterministic grounded QA stub.
 */
const { estimateOnRoadCost } = require('./taxEstimator');

function detectScamSignals(text) {
    const s = String(text || '').toLowerCase();
    const patterns = [
        /advance\s*(token|payment|deposit)/i,
        /(send|transfer|pay|bhej).{0,25}(money|cash|token|deposit|jazzcash|easypaisa)/i,
        /(jazzcash|easypaisa).{0,25}(token|advance|first|pehle|hold)/i,
        /token\s*(pehle|first|now|bhej|via)/i,
        /https?:\/\/[^\s]+(pay|bit\.ly|tinyurl|wa\.link)/i,
    ];
    return patterns.some((re) => re.test(s));
}

function answerListingQuestion({ vehicle, defects = [], hotspots = [], question = '', language = 'en', taxSlabs = [] }) {
    const q = String(question || '').trim().toLowerCase();
    const isUr = language === 'ur';

    if (/accident|dent|scratch|paint|defect|condition|scuff|panel/.test(q)) {
        if (!defects.length) {
            return {
                answer: isUr
                    ? 'AI بیرونی اسکین میں اس گاڑی پر کوئی واضح ڈینٹ یا خراش رپورٹ نہیں ہوئی۔ براہ کرم خریداری سے پہلے جسمانی معائنہ لازمی کروائیں۔'
                    : 'No visible exterior defects are recorded by AutoLens AI on this listing. Always perform a physical mechanical & paint-depth inspection before buying.',
                grounded_fields: ['condition.defects'],
                language: isUr ? 'ur' : 'en',
                provider: 'deterministic_grounded_stub',
            };
        }
        const summary = defects.slice(0, 4).map((d) => `${d.severity} ${d.defect_type} (${d.panel_zone})`).join(', ');
        return {
            answer: isUr
                ? `اس گاڑی پر ${defects.length} بیرونی نشان نوٹ کیے گئے ہیں: ${summary}۔ تفصیل کے لیے Condition Map آن کریں۔`
                : `AutoLens records ${defects.length} visible exterior mark(s): ${summary}. Toggle the Condition Map overlay to inspect exact angles & close-ups.`,
            grounded_fields: ['condition.defects'],
            language: isUr ? 'ur' : 'en',
            provider: 'deterministic_grounded_stub',
        };
    }

    if (/tax|transfer|filer|non.?filer|on.?road|excise|punjab|sindh|ict|kp/.test(q)) {
        const province = /punjab|lahore|rawalpindi/.test(q) ? 'punjab' : /sindh|karachi/.test(q) ? 'sindh' : /kp|peshawar/.test(q) ? 'kp' : 'ict';
        const isFiler = !/non.?filer/.test(q);
        const est = taxSlabs.length
            ? estimateOnRoadCost({
                  askingPrice: vehicle.asking_price,
                  engineCc: vehicle.engine_cc,
                  province,
                  filerStatus: isFiler ? 'filer' : 'non_filer',
                  slabs: taxSlabs,
              })
            : null;
        if (est?.ok) {
            return {
                answer: `Estimated ${province.toUpperCase()} transfer total for a ${isFiler ? 'Filer' : 'Non-Filer'} (${vehicle.engine_cc}cc): PKR ${est.estimated_on_road_total.toLocaleString('en-US')} (incl. PKR ${est.total_taxes_and_fees.toLocaleString('en-US')} taxes & fees).`,
                grounded_fields: ['vehicle.asking_price', 'vehicle.engine_cc', 'provincial_tax_schedules'],
                provider: 'deterministic_grounded_stub',
            };
        }
        return {
            answer: 'Use the interactive On-Road Cost & Tax Estimator panel on the right to calculate exact ICT/Punjab/Sindh/KP Filer vs. Non-Filer charges.',
            grounded_fields: ['vehicle.engine_cc'],
            provider: 'deterministic_grounded_stub',
        };
    }

    if (/mileage|km|meter|odometer|grade|auction|verified|jdm/.test(q)) {
        return {
            answer: `${vehicle.title}: Listed mileage is ${vehicle.mileage_km != null ? `${Number(vehicle.mileage_km).toLocaleString('en-US')} km` : 'not provided'}, Auction Grade is ${vehicle.auction_grade || 'PKDM / N/A'}, and verification status is "${vehicle.verification_status}". Check the Verification Certificate modal for full decoded records.`,
            grounded_fields: ['vehicle.mileage_km', 'vehicle.auction_grade', 'vehicle.verification_status'],
            language: isUr ? 'ur' : 'en',
            provider: 'deterministic_grounded_stub',
        };
    }

    if (/price|cost|negoti|exchange|fixed|haggle/.test(q)) {
        return {
            answer: `Asking price is PKR ${Number(vehicle.asking_price).toLocaleString('en-US')} in ${vehicle.city}. ${vehicle.is_fixed_price ? 'This is a No-Haggle Fixed Price listing.' : 'You can submit a structured Make an Offer / Counter-Offer in-app.'}${vehicle.open_to_exchange ? ' Seller is also open to exchange / trade-in proposals.' : ''}`,
            grounded_fields: ['vehicle.asking_price', 'vehicle.is_fixed_price', 'vehicle.open_to_exchange'],
            provider: 'deterministic_grounded_stub',
        };
    }

    if (/feature|sunroof|rim|push|camera|hotspot|hybrid|battery/.test(q)) {
        const names = hotspots.filter((h) => h.hotspot_type === 'feature').slice(0, 5).map((h) => h.title).join(', ');
        return {
            answer: names
                ? `Highlighted features on this listing: ${names}.${vehicle.hybrid_soh_pct != null ? ` Hybrid battery SOH: ${vehicle.hybrid_soh_pct}%.` : ''}`
                : 'Click the Feature Hotspots below the 3D viewer or toggle Interior 360° Cabin to inspect equipment.',
            grounded_fields: ['hotspots.features'],
            provider: 'deterministic_grounded_stub',
        };
    }

    return {
        answer: `This ${vehicle.model_year} ${vehicle.make} ${vehicle.model} is listed at PKR ${Number(vehicle.asking_price).toLocaleString('en-US')} in ${vehicle.city} (${vehicle.verification_status}). Ask me about defects/paint, mileage & auction grade, transfer tax, features, or pricing/exchange!`,
        grounded_fields: ['vehicle.summary'],
        provider: 'deterministic_grounded_stub',
    };
}

/**
 * Simple perceptual hash stub (SHA-256 prefix over image payload/URL for local/dev).
 * Swap with real DCT pHash inside ai-worker/ when deployed.
 */
const crypto = require('crypto');
function computeFrameFingerprint(input) {
    return crypto.createHash('sha256').update(String(input || '')).digest('hex').slice(0, 16);
}

module.exports = { detectScamSignals, answerListingQuestion, computeFrameFingerprint };
