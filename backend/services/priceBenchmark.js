/**
 * Explainable Market Price Benchmark (Module G: FR-MKT-07)
 *
 * Computes Great Deal / Fair Price / Above Market strictly from verified
 * comparable vehicles of the same make/model/year band.
 *  - Returns 'insufficient_data' below MIN_COMPARABLES (3)
 *  - Strictly ignores paid sponsorship / featured flags
 */

const MIN_COMPARABLES = 3;

function computeMedian(sortedNums) {
    const mid = Math.floor(sortedNums.length / 2);
    if (sortedNums.length % 2 === 0) {
        return Math.round((sortedNums[mid - 1] + sortedNums[mid]) / 2);
    }
    return Math.round(sortedNums[mid]);
}

function computePriceBenchmark({ subjectVehicle, comparableVehicles = [] }) {
    const askingPrice = Number(subjectVehicle?.asking_price);
    if (!Number.isFinite(askingPrice) || askingPrice <= 0) {
        return { status: 'insufficient_data', label: 'Unavailable', comp_count: 0, explanation: 'Missing asking price.' };
    }

    // Filter strictly to verified / published comparable vehicles (explicitly ignoring sponsored/featured boosts)
    const subjectYear = Number(subjectVehicle.model_year || 0);
    const validComps = (comparableVehicles || []).filter((c) => {
        if (!c || c.id === subjectVehicle.id) return false;
        const p = Number(c.asking_price);
        if (!Number.isFinite(p) || p <= 0) return false;
        if (subjectVehicle.make && c.make && c.make.toLowerCase() !== subjectVehicle.make.toLowerCase()) return false;
        if (subjectVehicle.model && c.model && c.model.toLowerCase() !== subjectVehicle.model.toLowerCase()) return false;
        if (subjectYear && c.model_year && Math.abs(Number(c.model_year) - subjectYear) > 1) return false;
        return true;
    });

    if (validComps.length < MIN_COMPARABLES) {
        return {
            status: 'insufficient_data',
            label: 'Insufficient Market Data',
            comp_count: validComps.length,
            median_price: null,
            deviation_pct: null,
            explanation: `At least ${MIN_COMPARABLES} verified comparable listings are needed to benchmark this price (${validComps.length} found).`,
        };
    }

    const prices = validComps.map((c) => Number(c.asking_price)).sort((a, b) => a - b);
    const medianPrice = computeMedian(prices);
    const minPrice = prices[0];
    const maxPrice = prices[prices.length - 1];
    const deviationPct = Math.round(((askingPrice - medianPrice) / medianPrice) * 1000) / 10;

    let tier = 'fair_price';
    let label = 'Fair Price';
    if (deviationPct <= -5) {
        tier = 'great_deal';
        label = 'Great Deal';
    } else if (deviationPct > 6) {
        tier = 'above_market';
        label = 'Above Market';
    }

    const diffAbs = Math.abs(askingPrice - medianPrice).toLocaleString('en-US');
    const dirWord = askingPrice < medianPrice ? 'below' : askingPrice > medianPrice ? 'above' : 'right at';

    return {
        status: 'benchmarked',
        tier,
        label,
        comp_count: validComps.length,
        median_price: medianPrice,
        min_price: minPrice,
        max_price: maxPrice,
        deviation_pct: deviationPct,
        sponsorship_ignored: true,
        explanation: `Priced PKR ${diffAbs} (${Math.abs(deviationPct)}%) ${dirWord} the PKR ${medianPrice.toLocaleString('en-US')} median across ${validComps.length} comparable ${subjectVehicle.make} ${subjectVehicle.model} listings.`,
    };
}

module.exports = {
    MIN_COMPARABLES,
    computePriceBenchmark,
};
