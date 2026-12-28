/**
 * Pure Car Finance / Auto-Loan Installment Calculator (PakWheels benchmark, FR-FIN-02).
 * Supports Conventional Auto Loans & Islamic Ijarah / Diminishing Musharakah estimates.
 */
function calculateCarFinance({
    vehiclePrice,
    downPaymentPct = 30,
    tenureYears = 5,
    annualRatePct = 18.5,
    financingType = 'conventional',
    annualInsurancePct = 1.75,
    trackerFeeMonthly = 0,
}) {
    const price = Math.max(0, Number(vehiclePrice) || 0);
    const dpPct = Math.min(70, Math.max(10, Number(downPaymentPct) || 30));
    const years = Math.min(7, Math.max(1, Math.round(Number(tenureYears) || 5)));
    const annualRate = Math.min(60, Math.max(0, Number(annualRatePct) || 0));
    const insPct = Math.min(10, Math.max(0, Number(annualInsurancePct) || 0));
    const tracker = Math.max(0, Number(trackerFeeMonthly) || 0);

    const downPayment = Math.round((price * dpPct) / 100);
    const principal = Math.max(0, price - downPayment);
    const months = years * 12;
    const monthlyRate = annualRate / 100 / 12;

    let baseMonthly = 0;
    if (principal > 0) {
        if (monthlyRate === 0) {
            baseMonthly = principal / months;
        } else {
            const factor = Math.pow(1 + monthlyRate, months);
            baseMonthly = (principal * monthlyRate * factor) / (factor - 1);
        }
    }

    const monthlyInsurance = Math.round((price * (insPct / 100)) / 12);
    const totalMonthly = Math.round(baseMonthly + monthlyInsurance + tracker);
    const totalPayable = downPayment + totalMonthly * months;
    const totalMarkup = Math.max(0, Math.round(baseMonthly * months - principal));

    return {
        vehicle_price: price,
        financing_type: financingType,
        down_payment_pct: dpPct,
        down_payment: downPayment,
        financed_amount: principal,
        tenure_years: years,
        tenure_months: months,
        annual_rate_pct: annualRate,
        monthly_principal_markup: Math.round(baseMonthly),
        monthly_insurance: monthlyInsurance,
        monthly_tracker: Math.round(tracker),
        monthly_installment: totalMonthly,
        total_markup: totalMarkup,
        total_payable: totalPayable,
        disclaimer: 'Indicative estimate only. Final installments depend on bank/Islamic financing approval, KIBOR, processing fees, and policy terms.',
    };
}

/**
 * Total Cost of Ownership (TCO) Quick Estimator (FR-PRICE-05).
 */
function calculateMonthlyTco({
    vehiclePrice,
    fuelType = 'petrol',
    monthlyKm = 1200,
    fuelPricePerLitre = 270,
    annualTokenTax = 5000,
    annualInsurancePct = 1.75,
}) {
    const km = Math.max(0, Number(monthlyKm) || 1200);
    const efficiencyMap = {
        hybrid: 22,
        phev: 28,
        electric: 35,
        petrol: 12,
        diesel: 14,
    };
    const kmPerUnit = efficiencyMap[String(fuelType).toLowerCase()] || 12;
    const monthlyFuel = Math.round((km / kmPerUnit) * Math.max(0, Number(fuelPricePerLitre) || 270));
    const monthlyInsurance = Math.round((Math.max(0, Number(vehiclePrice) || 0) * (annualInsurancePct / 100)) / 12);
    const monthlyToken = Math.round(Math.max(0, Number(annualTokenTax) || 0) / 12);
    return {
        fuel_type: fuelType,
        assumed_km_per_litre: kmPerUnit,
        monthly_km: km,
        monthly_fuel: monthlyFuel,
        monthly_insurance: monthlyInsurance,
        monthly_token_tax: monthlyToken,
        estimated_monthly_total: monthlyFuel + monthlyInsurance + monthlyToken,
        estimated_annual_total: (monthlyFuel + monthlyInsurance + monthlyToken) * 12,
    };
}

module.exports = { calculateCarFinance, calculateMonthlyTco };
