/**
 * Pure Japanese Auction Sheet Symbol Decoder & Tampering Detector (FR-DOC-01, FR-DOC-02, FR-DOC-07)
 * Translates USS / TAA / JU / ARAI exterior diagram marks into plain English & Urdu.
 */

const SYMBOL_DICTIONARY = {
    A1: { en: 'Small faint scratch (barely noticeable)', ur: 'ہلکی چھوٹی خراش (بمشکل نظر آنے والی)', severity: 'minor' },
    A2: { en: 'Visible surface scratch', ur: 'نمایاں سطحی خراش', severity: 'moderate' },
    A3: { en: 'Deep or long scratch requiring paintwork', ur: 'گہری یا لمبی خراش (پینٹ درکار)', severity: 'major' },
    U1: { en: 'Small shallow dent (thumb-sized)', ur: 'چھوٹا ہلکا ڈینٹ', severity: 'minor' },
    U2: { en: 'Medium noticeable dent', ur: 'درمیانہ نمایاں ڈینٹ', severity: 'moderate' },
    U3: { en: 'Large or deep dent', ur: 'بڑا یا گہرا ڈینٹ', severity: 'major' },
    W1: { en: 'Minor repainted/repaired area (barely visible)', ur: 'ہلکی ٹچنگ یا مرمت شدہ حصہ', severity: 'minor' },
    W2: { en: 'Noticeable panel repair or repaint with wave', ur: 'نمایاں ری پینٹ یا پینل مرمت', severity: 'moderate' },
    W3: { en: 'Heavy panel repair / poor repaint finish', ur: 'بھاری مرمت یا واضح ری پینٹ', severity: 'major' },
    X:  { en: 'Panel requires replacement', ur: 'پینل تبدیل کرنے کی ضرورت ہے', severity: 'major' },
    XX: { en: 'Panel has been replaced', ur: 'پینل پہلے تبدیل کیا جا چکا ہے', severity: 'major' },
    S:  { en: 'Surface rust present', ur: 'سطحی زنگ موجود ہے', severity: 'moderate' },
    S1: { en: 'Small localized surface rust', ur: 'ہلکا مقامی زنگ', severity: 'minor' },
    S2: { en: 'Noticeable rust area', ur: 'نمایاں زنگ آلود حصہ', severity: 'moderate' },
    C:  { en: 'Corrosion present', ur: 'زنگ اور گل سڑ موجود ہے', severity: 'major' },
    C1: { en: 'Mild corrosion starting', ur: 'ابتدائی زنگ کا اثر', severity: 'moderate' },
    C2: { en: 'Heavy corrosion', ur: 'شدید زنگ', severity: 'major' },
    B1: { en: 'Small dent with scratch', ur: 'خراش کے ساتھ چھوٹا ڈینٹ', severity: 'minor' },
    B2: { en: 'Medium dent with scratch', ur: 'خراش کے ساتھ درمیانہ ڈینٹ', severity: 'moderate' },
    P:  { en: 'Paint fade or peeling', ur: 'پینٹ اترنا یا مدھم ہونا', severity: 'moderate' },
    G:  { en: 'Windshield stone chip', ur: 'ونڈ اسکرین پر پتھر کا نشان', severity: 'minor' },
    Y1: { en: 'Small crack/tear on bumper', ur: 'بمپر پر چھوٹی دراڑ', severity: 'minor' },
    Y2: { en: 'Medium crack/tear', ur: 'درمیانی دراڑ', severity: 'moderate' },
    Y3: { en: 'Large crack/tear', ur: 'بڑی دراڑ', severity: 'major' },
};

const GRADE_RANK = {
    '6': 7, 'S': 7, '5': 6, '4.5': 5, '4': 4, '3.5': 3, '3': 2, '2': 1, '1': 1, 'RA': 0, 'R': 0, '***': -1, '0': -1,
};

const GRADE_MEANING = {
    '5':   { en: 'Near-new condition, minimal mileage', ur: 'تقریباً نئی حالت، بہت کم مائلیج' },
    '4.5': { en: 'Very clean vehicle with only minor marks', ur: 'بہت صاف گاڑی، صرف معمولی نشانات' },
    '4':   { en: 'Clean used condition with normal wear', ur: 'صاف استعمال شدہ حالت' },
    '3.5': { en: 'Average condition with visible scratches or dents', ur: 'اوسط حالت، چند نمایاں خراشیں یا ڈینٹ' },
    '3':   { en: 'Heavy cosmetic wear or noticeable repairs', ur: 'زیادہ استعمال یا نمایاں مرمت' },
    'R':   { en: 'Accident repaired / structural panel replaced', ur: 'ایکسیڈنٹ مرمت شدہ گاڑی (آر گریڈ)' },
    'RA':  { en: 'Minor accident repaired vehicle', ur: 'معمولی ایکسیڈنٹ مرمت شدہ (آر اے گریڈ)' },
    '***': { en: 'Major accident, flood, or non-running vehicle', ur: 'شدید ایکسیڈنٹ یا سیلاب متاثرہ گاڑی' },
};

function decodeJdmSymbol(code, panel = null) {
    const clean = String(code || '').trim().toUpperCase();
    const entry = SYMBOL_DICTIONARY[clean];
    if (!entry) {
        return {
            code: clean,
            panel: panel || null,
            en: `Auction inspector mark "${clean}"`,
            ur: `آکشن انسپکٹر کا نشان "${clean}"`,
            severity: 'minor',
        };
    }
    return {
        code: clean,
        panel: panel || null,
        ...entry,
    };
}

function decodeJdmSymbols(marks = []) {
    return marks.map((m) => {
        if (typeof m === 'string') return decodeJdmSymbol(m);
        return decodeJdmSymbol(m.code, m.panel);
    });
}

function describeAuctionGrade(grade) {
    const g = String(grade || '').trim().toUpperCase();
    return GRADE_MEANING[g] || { en: `Auction Grade ${g || 'Unknown'}`, ur: `آکشن گریڈ ${g || 'نامعلوم'}` };
}

/**
 * Automated JDM Fraud & Tampering Cross-Check (FR-DOC-01, FR-DOC-02):
 *  - Detects odometer rollback (listing mileage lower than historical Japan auction mileage)
 *  - Detects forged paper auction sheets (claimed paper grade > verified master grade, e.g. R -> 4.5)
 *  - Flags accident/flood/fire/airbag history
 */
function detectJdmTampering({ auctionRecord, listingMileageKm = null, paperClaimedGrade = null }) {
    const flags = [];
    if (!auctionRecord) return flags;

    const auctionKm = auctionRecord.auction_mileage_km !== null && auctionRecord.auction_mileage_km !== undefined
        ? Number(auctionRecord.auction_mileage_km)
        : null;
    const listedKm = listingMileageKm !== null && listingMileageKm !== undefined
        ? Number(listingMileageKm)
        : null;

    if (auctionKm !== null && listedKm !== null && listedKm < auctionKm) {
        flags.push({
            code: 'ODOMETER_ROLLBACK',
            severity: 'critical',
            message_en: `Odometer discrepancy detected: Japan auction record shows ${auctionKm.toLocaleString('en-US')} km, which is higher than the listed ${listedKm.toLocaleString('en-US')} km.`,
            message_ur: `میٹر ریورس کا شبہ: جاپانی آکشن ریکارڈ میں مائلیج ${auctionKm.toLocaleString('en-US')} کلومیٹر ہے جو درج شدہ ${listedKm.toLocaleString('en-US')} کلومیٹر سے زیادہ ہے۔`,
        });
    }

    const masterGrade = String(auctionRecord.overall_grade || '').trim().toUpperCase();
    const claimedGrade = String(paperClaimedGrade || '').trim().toUpperCase();
    if (masterGrade && claimedGrade && masterGrade !== claimedGrade) {
        const masterRank = GRADE_RANK[masterGrade];
        const claimedRank = GRADE_RANK[claimedGrade];
        if (masterRank !== undefined && claimedRank !== undefined && claimedRank > masterRank) {
            flags.push({
                code: 'FORGED_AUCTION_GRADE',
                severity: 'critical',
                message_en: `Auction grade mismatch: Uploaded paper claims Grade ${claimedGrade}, while official auction master record shows Grade ${masterGrade}.`,
                message_ur: `جعلی آکشن گریڈ کا شبہ: کاغذ پر گریڈ ${claimedGrade} درج ہے جبکہ اصل جاپانی ریکارڈ گریڈ ${masterGrade} دکھاتا ہے۔`,
            });
        }
    }

    const remarksLower = String(auctionRecord.remarks_en || '').toLowerCase();
    const isAccidentOrFlood =
        ['R', 'RA', '***', '0'].includes(masterGrade) ||
        /(flood|water damage|fire|airbag deployed|core support|frame repair|salvage)/i.test(remarksLower);
    if (isAccidentOrFlood) {
        flags.push({
            code: 'ACCIDENT_OR_FLOOD_HISTORY',
            severity: 'warning',
            message_en: `Auction sheet indicates accident, flood, or structural repair history (Grade ${masterGrade}).`,
            message_ur: `آکشن شیٹ میں ایکسیڈنٹ، سیلاب یا باڈی مرمت کا ریکارڈ موجود ہے (گریڈ ${masterGrade})۔`,
        });
    }

    return flags;
}

module.exports = {
    SYMBOL_DICTIONARY,
    GRADE_RANK,
    decodeJdmSymbol,
    decodeJdmSymbols,
    describeAuctionGrade,
    detectJdmTampering,
};
