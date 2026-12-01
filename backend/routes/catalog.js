/**
 * Public new-car catalogue: /api/catalog/*
 */
const express = require('express');
const { query, param, validationResult, matchedData } = require('express-validator');
const repo = require('../services/catalogRepository');
const { searchCars, getCarDetail, getSummaries, SORTS, AVAILABILITY_FILTERS } = require('../services/catalogService');

const router = express.Router();

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const BODY_TYPES = ['sedan', 'hatchback', 'suv', 'crossover', 'pickup', 'van'];
const TRANSMISSIONS = ['manual', 'automatic', 'cvt', 'dct'];
const FUELS = ['petrol', 'diesel', 'hybrid', 'phev', 'electric'];

const slugQuery = (name) => query(name).optional({ values: 'falsy' }).trim().toLowerCase()
    .matches(SLUG).withMessage(`${name} must be a valid slug`);
const cityQuery = () => query('city').optional({ values: 'falsy' }).trim()
    .isLength({ max: 60 }).matches(/^[\p{L} .'-]+$/u).withMessage('city contains invalid characters');

const validate = (req, res, next) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
        return res.status(400).json({
            success: false,
            error: 'Invalid request',
            errors: errors.array().map((e) => ({ field: e.path, message: e.msg })),
        });
    }
    req.valid = matchedData(req, { locations: ['query', 'params'] });
    return next();
};

router.get('/brands', async (_req, res) => {
    res.json({ success: true, brands: await repo.listBrands() });
});

router.get('/models', [slugQuery('brand')], validate, async (req, res) => {
    res.json({ success: true, models: await repo.listModels(req.valid.brand) });
});

router.get('/variants', [
    query('model').trim().toLowerCase().notEmpty().withMessage('model is required')
        .matches(SLUG).withMessage('model must be a valid slug'),
], validate, async (req, res) => {
    res.json({ success: true, variants: await repo.listVariantsForModel(req.valid.model) });
});

router.get('/cities', async (_req, res) => {
    res.json({ success: true, cities: await repo.listCities() });
});

router.get('/stats', async (_req, res) => {
    res.json({ success: true, stats: await repo.getStats() });
});

router.get('/cars', [
    query('q').optional({ values: 'falsy' }).trim().isLength({ max: 80 }).withMessage('q is too long'),
    slugQuery('brand'),
    slugQuery('model'),
    slugQuery('variant'),
    query('body_type').optional({ values: 'falsy' }).isIn(BODY_TYPES).withMessage('Unknown body_type'),
    query('transmission').optional({ values: 'falsy' }).isIn(TRANSMISSIONS).withMessage('Unknown transmission'),
    query('fuel_type').optional({ values: 'falsy' }).isIn(FUELS).withMessage('Unknown fuel_type'),
    query('min_price').optional({ values: 'falsy' }).isInt({ min: 0, max: 1e11 }).withMessage('min_price must be a whole number').toInt(),
    query('max_price').optional({ values: 'falsy' }).isInt({ min: 0, max: 1e11 }).withMessage('max_price must be a whole number').toInt(),
    cityQuery(),
    query('availability').optional({ values: 'falsy' }).isIn(AVAILABILITY_FILTERS).withMessage('Unknown availability filter'),
    query('max_delivery_days').optional({ values: 'falsy' }).isInt({ min: 0, max: 365 }).toInt(),
    query('sort').optional({ values: 'falsy' }).isIn(SORTS).withMessage(`sort must be one of ${SORTS.join(', ')}`),
    query('page').optional({ values: 'falsy' }).isInt({ min: 1, max: 1000 }).toInt(),
    query('limit').optional({ values: 'falsy' }).isInt({ min: 1, max: 48 }).toInt(),
], validate, async (req, res) => {
    const f = req.valid;
    if (f.min_price != null && f.max_price != null && f.min_price > f.max_price) {
        return res.status(400).json({ success: false, error: 'min_price cannot be greater than max_price' });
    }
    const result = await searchCars({ ...f, page: f.page || 1, limit: f.limit || 12, sort: f.sort || 'highest_score' });
    return res.json({ success: true, ...result });
});

// Summaries for a short list of cars, e.g. the buyer's recently viewed cars.
router.get('/summaries', [
    query('slugs').trim().notEmpty().withMessage('slugs is required')
        .custom((v) => {
            const list = v.split(',');
            if (list.length > 12) throw new Error('At most 12 slugs');
            if (!list.every((x) => SLUG.test(x))) throw new Error('Invalid slug in list');
            return true;
        }),
], validate, async (req, res) => {
    const slugs = [...new Set(req.valid.slugs.split(','))];
    res.json({ success: true, cars: await getSummaries({ slugs }) });
});

router.get('/cars/:slug', [
    param('slug').trim().toLowerCase().matches(SLUG).withMessage('Invalid car slug'),
    cityQuery(),
], validate, async (req, res) => {
    const detail = await getCarDetail(req.valid.slug, { city: req.valid.city });
    if (!detail) return res.status(404).json({ success: false, error: 'Car not found' });
    return res.json({ success: true, ...detail });
});

module.exports = router;
