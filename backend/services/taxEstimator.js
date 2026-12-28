/**
 * Pure Pakistani Provincial On-Road Cost Estimator (Module G: FR-MKT-04)
 *
 * Calculates registration/transfer fee, FBR Withholding Tax (Filer vs. Non-Filer),
 * and annual token tax across ICT, Punjab, Sindh, and KP.
 * Handles missing engine_cc honestly — NEVER defaults silently to 0 or 1000cc.
 */

const VALID_PROVINCES = ['ict', 'punjab', 'sindh', 'kp'];
const VALID_REG_TYPES = ['transfer', 'new'];

const DEFAULT_SCHEDULES = [
    // ICT
    { province: 'ict', reg_type: 'transfer', min_cc: 0, max_cc: 1000, registration_fee: 5500, wht_filer: 7500, wht_non_filer: 22500, token_tax_annual: 2500, effective_date: '2025-07-01' },
    { province: 'ict', reg_type: 'transfer', min_cc: 1001, max_cc: 1300, registration_fee: 8500, wht_filer: 12500, wht_non_filer: 37500, token_tax_annual: 5000, effective_date: '2025-07-01' },
    { province: 'ict', reg_type: 'transfer', min_cc: 1301, max_cc: 1600, registration_fee: 12000, wht_filer: 18750, wht_non_filer: 56250, token_tax_annual: 9000, effective_date: '2025-07-01' },
    { province: 'ict', reg_type: 'transfer', min_cc: 1601, max_cc: 1800, registration_fee: 16000, wht_filer: 37500, wht_non_filer: 112500, token_tax_annual: 12000, effective_date: '2025-07-01' },
    { province: 'ict', reg_type: 'transfer', min_cc: 1801, max_cc: 2000, registration_fee: 22000, wht_filer: 50000, wht_non_filer: 150000, token_tax_annual: 18000, effective_date: '2025-07-01' },
    { province: 'ict', reg_type: 'transfer', min_cc: 2001, max_cc: 9999, registration_fee: 35000, wht_filer: 90000, wht_non_filer: 270000, token_tax_annual: 30000, effective_date: '2025-07-01' },
    // Punjab
    { province: 'punjab', reg_type: 'transfer', min_cc: 0, max_cc: 1000, registration_fee: 4500, wht_filer: 7500, wht_non_filer: 22500, token_tax_annual: 2000, effective_date: '2025-07-01' },
    { province: 'punjab', reg_type: 'transfer', min_cc: 1001, max_cc: 1300, registration_fee: 7500, wht_filer: 12500, wht_non_filer: 37500, token_tax_annual: 4500, effective_date: '2025-07-01' },
    { province: 'punjab', reg_type: 'transfer', min_cc: 1301, max_cc: 1600, registration_fee: 11500, wht_filer: 18750, wht_non_filer: 56250, token_tax_annual: 8500, effective_date: '2025-07-01' },
    { province: 'punjab', reg_type: 'transfer', min_cc: 1601, max_cc: 1800, registration_fee: 15500, wht_filer: 37500, wht_non_filer: 112500, token_tax_annual: 11500, effective_date: '2025-07-01' },
    { province: 'punjab', reg_type: 'transfer', min_cc: 1801, max_cc: 2000, registration_fee: 21000, wht_filer: 50000, wht_non_filer: 150000, token_tax_annual: 16500, effective_date: '2025-07-01' },
    { province: 'punjab', reg_type: 'transfer', min_cc: 2001, max_cc: 9999, registration_fee: 32000, wht_filer: 90000, wht_non_filer: 270000, token_tax_annual: 28000, effective_date: '2025-07-01' },
    // Sindh
    { province: 'sindh', reg_type: 'transfer', min_cc: 0, max_cc: 1000, registration_fee: 4200, wht_filer: 7500, wht_non_filer: 22500, token_tax_annual: 1800, effective_date: '2025-07-01' },
    { province: 'sindh', reg_type: 'transfer', min_cc: 1001, max_cc: 1300, registration_fee: 6800, wht_filer: 12500, wht_non_filer: 37500, token_tax_annual: 4200, effective_date: '2025-07-01' },
    { province: 'sindh', reg_type: 'transfer', min_cc: 1301, max_cc: 1600, registration_fee: 10500, wht_filer: 18750, wht_non_filer: 56250, token_tax_annual: 7800, effective_date: '2025-07-01' },
    { province: 'sindh', reg_type: 'transfer', min_cc: 1601, max_cc: 1800, registration_fee: 14500, wht_filer: 37500, wht_non_filer: 112500, token_tax_annual: 11000, effective_date: '2025-07-01' },
    { province: 'sindh', reg_type: 'transfer', min_cc: 1801, max_cc: 2000, registration_fee: 19500, wht_filer: 50000, wht_non_filer: 150000, token_tax_annual: 15500, effective_date: '2025-07-01' },
    { province: 'sindh', reg_type: 'transfer', min_cc: 2001, max_cc: 9999, registration_fee: 30000, wht_filer: 90000, wht_non_filer: 270000, token_tax_annual: 26000, effective_date: '2025-07-01' },
    // KP
    { province: 'kp', reg_type: 'transfer', min_cc: 0, max_cc: 1000, registration_fee: 3800, wht_filer: 7500, wht_non_filer: 22500, token_tax_annual: 1600, effective_date: '2025-07-01' },
    { province: 'kp', reg_type: 'transfer', min_cc: 1001, max_cc: 1300, registration_fee: 6200, wht_filer: 12500, wht_non_filer: 37500, token_tax_annual: 3800, effective_date: '2025-07-01' },
    { province: 'kp', reg_type: 'transfer', min_cc: 1301, max_cc: 1600, registration_fee: 9500, wht_filer: 18750, wht_non_filer: 56250, token_tax_annual: 7000, effective_date: '2025-07-01' },
    { province: 'kp', reg_type: 'transfer', min_cc: 1601, max_cc: 1800, registration_fee: 13500, wht_filer: 37500, wht_non_filer: 112500, token_tax_annual: 10000, effective_date: '2025-07-01' },
    { province: 'kp', reg_type: 'transfer', min_cc: 1801, max_cc: 2000, registration_fee: 18000, wht_filer: 50000, wht_non_filer: 150000, token_tax_annual: 14500, effective_date: '2025-07-01' },
    { province: 'kp', reg_type: 'transfer', min_cc: 2001, max_cc: 9999, registration_fee: 28000, wht_filer: 90000, wht_non_filer: 270000, token_tax_annual: 24000, effective_date: '2025-07-01' },
];

function estimateOnRoadCost({
    askingPrice,
    engineCc,
    province = 'ict',
    regType = 'transfer',
    isFiler = true,
    schedules = null,
}) {
    const price = Number(askingPrice);
    const prov = String(province || 'ict').toLowerCase();
    const rType = String(regType || 'transfer').toLowerCase();

    if (!VALID_PROVINCES.includes(prov)) {
        return { status: 'invalid_province', error: `Unsupported province "${province}". Choose ict, punjab, sindh, or kp.` };
    }
    if (!VALID_REG_TYPES.includes(rType)) {
        return { status: 'invalid_reg_type', error: 'regType must be transfer or new.' };
    }
    if (!Number.isFinite(price) || price <= 0) {
        return { status: 'invalid_price', error: 'Asking price must be a positive amount.' };
    }

    // FR-MKT-04: Never fabricate tax numbers when engine_cc is missing!
    const cc = engineCc === null || engineCc === undefined || engineCc === '' ? null : Number(engineCc);
    if (cc === null || !Number.isFinite(cc) || cc <= 0) {
        return {
            status: 'missing_engine_cc',
            province: prov,
            reg_type: rType,
            is_filer: Boolean(isFiler),
            asking_price: price,
            estimated_on_road_total: null,
            message: 'Engine displacement (cc) is not provided on this listing. Enter the engine cc to estimate provincial registration & withholding taxes.',
        };
    }

    const poolList = Array.isArray(schedules) && schedules.length ? schedules : DEFAULT_SCHEDULES;
    let slab = poolList.find(
        (s) =>
            s.province === prov &&
            s.reg_type === rType &&
            s.is_active !== false &&
            cc >= Number(s.min_cc) &&
            cc <= Number(s.max_cc)
    );

    // If 'new' registration slab isn't separately configured, derive transparently from transfer schedule + 1.5% new-reg surcharge
    let newRegSurcharge = 0;
    if (!slab && rType === 'new') {
        slab = poolList.find(
            (s) =>
                s.province === prov &&
                s.reg_type === 'transfer' &&
                s.is_active !== false &&
                cc >= Number(s.min_cc) &&
                cc <= Number(s.max_cc)
        );
        if (slab) newRegSurcharge = Math.round(price * 0.015);
    }

    if (!slab) {
        return {
            status: 'slab_not_found',
            province: prov,
            reg_type: rType,
            engine_cc: cc,
            asking_price: price,
            estimated_on_road_total: null,
            message: `No tax slab configured for ${prov.toUpperCase()} (${cc}cc).`,
        };
    }

    const registrationFee = Number(slab.registration_fee) + newRegSurcharge;
    const whtFiler = Number(slab.wht_filer);
    const whtNonFiler = Number(slab.wht_non_filer);
    const withholdingTax = isFiler ? whtFiler : whtNonFiler;
    const tokenTaxAnnual = Number(slab.token_tax_annual);
    const totalTaxesAndFees = registrationFee + withholdingTax + tokenTaxAnnual;

    return {
        status: 'estimated',
        province: prov,
        reg_type: rType,
        engine_cc: cc,
        is_filer: Boolean(isFiler),
        asking_price: price,
        breakdown: {
            registration_or_transfer_fee: registrationFee,
            withholding_tax: withholdingTax,
            token_tax_annual: tokenTaxAnnual,
            total_taxes_and_fees: totalTaxesAndFees,
        },
        filer_savings: Math.max(0, whtNonFiler - whtFiler),
        estimated_on_road_total: price + totalTaxesAndFees,
        effective_date: slab.effective_date || '2025-07-01',
        disclaimer: 'Indicative estimate based on provincial Excise & FBR schedules; confirm exact challan amounts at transfer time.',
    };
}

module.exports = {
    VALID_PROVINCES,
    VALID_REG_TYPES,
    DEFAULT_SCHEDULES,
    estimateOnRoadCost,
};
