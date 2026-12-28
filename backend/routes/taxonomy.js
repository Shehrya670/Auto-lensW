/**
 * Shared Vehicle Taxonomy API — /api/taxonomy (Public)
 * Retains car_brands, car_models, car_variants & active cities for Capture Studio
 * cascading dropdowns and 3D Marketplace filters.
 */
const express = require('express');
const { query } = require('express-validator');
const pool = require('../db');
const { validate } = require('../middleware/validate');

const router = express.Router();

router.get('/brands', async (_req, res) => {
    const { rows } = await pool.query(
        'SELECT id, name, slug, country FROM car_brands WHERE is_active = true ORDER BY name ASC'
    );
    return res.json({ success: true, brands: rows });
});

router.get(
    '/models',
    [query('brand').optional({ values: 'falsy' }).trim().toLowerCase().matches(/^[a-z0-9-]+$/)],
    validate,
    async (req, res) => {
        const { rows } = req.valid.brand
            ? await pool.query(
                  `SELECT m.id, m.name, m.slug, m.body_type, b.slug AS brand_slug
                   FROM car_models m
                   JOIN car_brands b ON b.id = m.brand_id
                   WHERE b.slug = $1
                   ORDER BY m.name ASC`,
                  [req.valid.brand]
              )
            : await pool.query('SELECT id, name, slug, body_type FROM car_models ORDER BY name ASC');
        return res.json({ success: true, models: rows });
    }
);

router.get(
    '/variants',
    [query('model').trim().toLowerCase().matches(/^[a-z0-9-]+$/)],
    validate,
    async (req, res) => {
        const { rows } = await pool.query(
            `SELECT v.id, v.variant_name, v.slug, v.model_year, v.engine, v.engine_cc, v.transmission, v.fuel_type
             FROM car_variants v
             JOIN car_models m ON m.id = v.model_id
             WHERE m.slug = $1 AND v.is_active = true
             ORDER BY v.model_year DESC, v.variant_name ASC`,
            [req.valid.model]
        );
        return res.json({ success: true, variants: rows });
    }
);

router.get('/cities', async (_req, res) => {
    const { rows } = await pool.query(
        `SELECT DISTINCT city FROM vehicles_3d WHERE status = 'published' ORDER BY city ASC`
    );
    const defaults = ['Islamabad', 'Rawalpindi', 'Lahore', 'Karachi', 'Peshawar', 'Multan', 'Faisalabad', 'Quetta'];
    const merged = [...new Set([...rows.map((r) => r.city), ...defaults])].sort();
    return res.json({ success: true, cities: merged.map((city) => ({ city })) });
});

module.exports = router;
