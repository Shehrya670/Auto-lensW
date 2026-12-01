/**
 * Deal Intelligence API — /api/v1
 *
 *   GET  /api/v1/health             service liveness
 *   GET  /api/v1/deal-score/config  active weights + engine version
 *   POST /api/v1/deal-score         score a peer group of offers for ONE variant
 *
 * POST body:
 *   { "offers": [ { id, base_price, discount_amount?, additional_charges?,
 *       insurance_cost?, registration_cost?, other_costs?, booking_amount?,
 *       booking_refundable?, availability_status?, delivery_estimate_days?,
 *       dealer?: { verification_status, review_count, avg_rating,
 *                  enquiry_count, responded_count } } ],
 *     "weights": { cost, availability, delivery, reliability, flexibility }?  }
 *   Omitted or null cost fields mean "not provided" — never zero.
 *
 * Response: { success, scoring_version, weights_version, weights, results:
 *   [{ offer_id, rank, total_score, factors, cost, explanation, missing_data,
 *      is_estimated, scoring_version, calculated_at }] }
 */
const express = require('express');
const rateLimit = require('express-rate-limit');
const { scoreOffers, DealScoreValidationError, SCORING_VERSION, FACTORS } = require('../services/dealScore');
const repo = require('../services/catalogRepository');

const router = express.Router();
const MAX_OFFERS = 50;

const scoreLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 60,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, error: 'Too many scoring requests, please slow down' },
});

router.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: 'deal-intelligence', scoring_version: SCORING_VERSION });
});

router.get('/deal-score/config', async (_req, res) => {
    const { version, weights } = await repo.getActiveWeights();
    res.json({ success: true, scoring_version: SCORING_VERSION, weights_version: version, weights, factors: FACTORS });
});

router.post('/deal-score', scoreLimiter, async (req, res) => {
    const { offers, weights: customWeights } = req.body || {};
    if (!Array.isArray(offers) || offers.length === 0) {
        return res.status(400).json({ success: false, error: 'offers must be a non-empty array' });
    }
    if (offers.length > MAX_OFFERS) {
        return res.status(400).json({ success: false, error: `At most ${MAX_OFFERS} offers can be scored at once` });
    }
    const ids = offers.map((o) => (o && o.id !== undefined ? String(o.id) : null));
    if (new Set(ids).size !== ids.length) {
        return res.status(400).json({ success: false, error: 'Each offer needs a unique id' });
    }

    let weights; let weightsVersion;
    if (customWeights !== undefined) {
        weights = customWeights; weightsVersion = 'custom';
    } else {
        ({ weights, version: weightsVersion } = await repo.getActiveWeights());
    }

    try {
        const results = scoreOffers(offers, { weights });
        return res.json({ success: true, scoring_version: SCORING_VERSION, weights_version: weightsVersion, weights, results });
    } catch (err) {
        if (err instanceof DealScoreValidationError) {
            return res.status(400).json({ success: false, error: 'Invalid offer data', errors: err.errors });
        }
        throw err;
    }
});

module.exports = router;
