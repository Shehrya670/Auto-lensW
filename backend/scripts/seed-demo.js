/**
 * AutoLens v2.0 DEMO seed — safe to rerun.
 *
 * Seeds shared vehicle taxonomy (car_brands / car_models / car_variants),
 * demo buyer & dealership accounts, verified 3D vehicles (vehicles_3d) with
 * exterior spin frames, interior panoramas, feature & proof-shot hotspots,
 * price-drop history, vehicle history timeline events, 200-pt inspection
 * reports, and dealer reviews.
 *
 * All demo rows are flagged is_demo = true. Demo account passwords come from
 * SEED_DEMO_PASSWORD if set, otherwise a random password is generated once.
 */
const crypto = require('crypto');
const bcrypt = require('bcryptjs');

const PRICE_SOURCE = 'DEMO — illustrative benchmark value, not an official price';

const BRANDS = ['Toyota', 'Honda', 'Suzuki', 'Kia', 'Hyundai', 'Changan', 'Haval', 'Daihatsu'];

const CATALOGUE = [
    ['Toyota', 'Corolla', 'sedan', 2014, [
        ['Altis 1.6 X CVT', 2025, '1.6L Dual VVT-i', 1598, 'cvt', 'petrol', 5, 6_700_000, ['Push start', 'Climate control', 'Reverse camera']],
        ['Altis Grande 1.8 CVT', 2025, '1.8L Dual VVT-i', 1798, 'cvt', 'petrol', 5, 7_600_000, ['Leather seats', 'Sunroof', 'Cruise control']],
    ]],
    ['Toyota', 'Yaris', 'sedan', 2020, [
        ['GLi 1.3 MT', 2025, '1.3L Dual VVT-i', 1329, 'manual', 'petrol', 5, 4_600_000, ['Power windows', 'Touch infotainment']],
        ['ATIV X 1.5 CVT', 2025, '1.5L Dual VVT-i', 1496, 'cvt', 'petrol', 5, 5_500_000, ['Push start', 'Alloy wheels', 'Climate control']],
    ]],
    ['Daihatsu', 'Rocky', 'crossover', 2021, [
        ['G Premium Hybrid', 2023, '1.2L e-SMART Hybrid', 1196, 'cvt', 'hybrid', 5, 6_950_000, ['Smart Assist', 'Push start', 'Two-tone alloys']],
    ]],
    ['Honda', 'Civic', 'sedan', 2022, [
        ['Oriel 1.5 Turbo CVT', 2025, '1.5L VTEC Turbo', 1498, 'cvt', 'petrol', 5, 8_900_000, ['Honda Sensing', 'Digital cluster']],
        ['RS 1.5 Turbo CVT', 2025, '1.5L VTEC Turbo', 1498, 'cvt', 'petrol', 5, 9_800_000, ['Bose audio', 'Wireless charging', 'Honda Sensing']],
    ]],
    ['Honda', 'City', 'sedan', 2021, [
        ['1.2 MT', 2025, '1.2L i-VTEC', 1199, 'manual', 'petrol', 5, 4_700_000, ['Touch infotainment', 'Rear parking sensors']],
        ['Aspire 1.5 CVT', 2025, '1.5L i-VTEC', 1497, 'cvt', 'petrol', 5, 5_600_000, ['Push start', 'Cruise control', 'Climate control']],
    ]],
    ['Suzuki', 'Alto', 'hatchback', 2019, [
        ['VXR 660cc MT', 2025, '660cc R06A', 658, 'manual', 'petrol', 4, 2_600_000, ['Air conditioning', 'Power steering']],
        ['VXL AGS 660cc', 2025, '660cc R06A', 658, 'automatic', 'petrol', 4, 2_950_000, ['Auto gear shift', 'Touch infotainment']],
    ]],
    ['Suzuki', 'Swift', 'hatchback', 2022, [
        ['GLX 1.2 CVT', 2025, '1.2L K12', 1197, 'cvt', 'petrol', 5, 4_900_000, ['Push start', 'Alloy wheels', 'Reverse camera']],
    ]],
    ['Kia', 'Sportage', 'suv', 2019, [
        ['AWD 2.0 AT', 2025, '2.0L MPi', 1999, 'automatic', 'petrol', 5, 9_400_000, ['All-wheel drive', 'Ventilated seats', 'Panoramic sunroof']],
    ]],
    ['Hyundai', 'Tucson', 'suv', 2020, [
        ['AWD Ultimate 2.0 AT', 2025, '2.0L MPi', 1999, 'automatic', 'petrol', 5, 9_300_000, ['All-wheel drive', 'Panoramic sunroof', 'Lane keep assist']],
    ]],
    ['Changan', 'Alsvin', 'sedan', 2021, [
        ['1.5 Lumiere DCT', 2025, '1.5L DOHC', 1500, 'dct', 'petrol', 5, 4_900_000, ['Sunroof', 'Push start', 'Cruise control']],
    ]],
    ['Haval', 'H6', 'suv', 2021, [
        ['1.5T HEV', 2025, '1.5L Turbo Hybrid', 1497, 'dct', 'hybrid', 5, 10_900_000, ['360° camera', 'Adaptive cruise', 'Hybrid drivetrain']],
    ]],
];

const DEALERS = [
    ['margalla', 'Margalla Auto Hub (Demo)', 'Islamabad', 'Demo address — Sector G-9, Islamabad'],
    ['bluearea', 'Blue Area Car Point (Demo)', 'Islamabad', 'Demo address — Blue Area, Islamabad'],
    ['expressway', 'Expressway Motors (Demo)', 'Islamabad', 'Demo address — Islamabad Expressway'],
    ['saddar', 'Saddar Drive Centre (Demo)', 'Rawalpindi', 'Demo address — Saddar, Rawalpindi'],
    ['murree-road', 'Murree Road Autos (Demo)', 'Rawalpindi', 'Demo address — Murree Road, Rawalpindi'],
];

const BUYERS = [
    ['buyer', 'Demo Buyer', 'Islamabad'],
    ['buyer2', 'Demo Buyer Two', 'Rawalpindi'],
    ['buyer3', 'Demo Buyer Three', 'Islamabad'],
    ['buyer4', 'Demo Buyer Four', 'Rawalpindi'],
];

const slugify = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

async function seedDemo(pool, { log = console.log } = {}) {
    const client = await pool.connect();
    try {
        await client.query('BEGIN');

        const configured = process.env.SEED_DEMO_PASSWORD;
        const generated = configured ? null : crypto.randomBytes(9).toString('base64url');
        const passwordHash = await bcrypt.hash(configured || generated, 10);
        let createdAccounts = 0;

        const upsertUser = async (email, name, userType, city) => {
            const { rows } = await client.query(
                `INSERT INTO users (name, email, password, user_type, location, city, email_verified, is_demo)
                 VALUES ($1, $2, $3, $4, $5, $5, true, true)
                 ON CONFLICT (email) DO UPDATE
                    SET name = EXCLUDED.name, user_type = EXCLUDED.user_type, city = EXCLUDED.city, is_demo = true
                 RETURNING id, (xmax = 0) AS inserted`,
                [name, email, passwordHash, userType, city]
            );
            if (rows[0].inserted) createdAccounts += 1;
            return rows[0].id;
        };

        const buyerIds = [];
        for (const [key, name, city] of BUYERS) {
            buyerIds.push(await upsertUser(`${key}@autolens.test`, name, 'buyer', city));
        }

        // ── Shared Taxonomy (brands / models / variants) ────────────────────
        const brandIds = {};
        for (const name of BRANDS) {
            const { rows } = await client.query(
                `INSERT INTO car_brands (name, slug) VALUES ($1, $2)
                 ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
                [name, slugify(name)]
            );
            brandIds[name] = rows[0].id;
        }

        for (const [brand, model, bodyType, launchYear, modelVariants] of CATALOGUE) {
            const { rows: [m] } = await client.query(
                `INSERT INTO car_models (brand_id, name, slug, body_type, launch_year)
                 VALUES ($1, $2, $3, $4, $5)
                 ON CONFLICT (slug) DO UPDATE
                    SET name = EXCLUDED.name, body_type = EXCLUDED.body_type, launch_year = EXCLUDED.launch_year
                 RETURNING id`,
                [brandIds[brand], model, slugify(`${brand} ${model}`), bodyType, launchYear]
            );
            for (const [name, year, engine, cc, transmission, fuel, seats, price, features] of modelVariants) {
                const specs = {
                    features,
                    safety: ['ABS', 'Dual front airbags'].concat(price > 8_000_000 ? ['Stability control', '6 airbags'] : []),
                };
                await client.query(
                    `INSERT INTO car_variants (model_id, variant_name, slug, model_year, engine, engine_cc,
                        transmission, fuel_type, seating_capacity, ex_factory_price, price_source,
                        price_is_demo, specifications)
                     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,true,$12)
                     ON CONFLICT (slug) DO UPDATE SET
                        variant_name = EXCLUDED.variant_name, engine = EXCLUDED.engine,
                        engine_cc = EXCLUDED.engine_cc, transmission = EXCLUDED.transmission,
                        fuel_type = EXCLUDED.fuel_type, seating_capacity = EXCLUDED.seating_capacity,
                        ex_factory_price = EXCLUDED.ex_factory_price, price_source = EXCLUDED.price_source,
                        price_is_demo = true, specifications = EXCLUDED.specifications`,
                    [m.id, name, slugify(`${brand} ${model} ${name} ${year}`), year, engine, cc,
                     transmission, fuel, seats, price, PRICE_SOURCE, JSON.stringify(specs)]
                );
            }
        }

        // ── Demo Dealerships ────────────────────────────────────────────────
        const dealers = [];
        for (const [key, businessName, city, address] of DEALERS) {
            const ownerId = await upsertUser(`${key}@autolens.test`, `${businessName} Owner`, 'dealer', city);
            const { rows: [d] } = await client.query(
                `INSERT INTO dealers (owner_user_id, business_name, slug, owner_name, description, phone, email,
                    address, city, dealership_type, verification_status, verification_notes, verified_at, is_demo)
                 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'independent','verified',$10, now(), true)
                 ON CONFLICT (slug) DO UPDATE SET
                    business_name = EXCLUDED.business_name, city = EXCLUDED.city, address = EXCLUDED.address,
                    is_demo = true
                 RETURNING id`,
                [ownerId, businessName, slugify(businessName), `${businessName} Owner`,
                 'Fictional dealership created for AutoLens demo data. Not a real business.',
                 '+92 300 0000000', `${key}@autolens.test`, address, city,
                 'DEMO: auto-approved by seed script. No real documents were reviewed.']
            );
            dealers.push({ id: d.id, city, ownerId });
        }
        const dealerIds = dealers.map((d) => d.id);
        const dealerOwners = dealers.map((d) => d.ownerId);

        // ── Dealer Reviews ──────────────────────────────────────────────────
        await client.query('DELETE FROM dealer_reviews WHERE dealer_id = ANY($1)', [dealerIds]);
        for (let di = 0; di < 2; di += 1) {
            for (let bi = 0; bi < buyerIds.length; bi += 1) {
                await client.query(
                    `INSERT INTO dealer_reviews (buyer_id, dealer_id, rating, review, purchase_verified)
                     VALUES ($1,$2,$3,$4,false)`,
                    [buyerIds[bi], dealerIds[di], di === 0 ? 5 - (bi % 2) : 4 - (bi % 3 === 0 ? 1 : 0),
                     'DEMO review generated by the AutoLens seed script.']
                );
            }
        }

        // ── Demo 3D Verified Vehicles ───────────────────────────────────────
        await client.query('DELETE FROM vehicles_3d WHERE is_demo = true');
        const demo3d = [
            {
                slug: 'demo-toyota-corolla-altis-2025',
                ownerId: dealerOwners[0],
                dealerId: dealerIds[0],
                title: '2025 Toyota Corolla Altis 1.6 X CVT',
                make: 'Toyota', model: 'Corolla', variant: 'Altis 1.6 X CVT', year: 2025,
                body: 'sedan', city: 'Islamabad', regCity: 'Islamabad', price: 6_700_000, prevPrice: 6_950_000,
                mileage: 11200, trans: 'cvt', fuel: 'petrol', color: 'Super White', cc: 1598,
                grade: null, status: 'published', verify: 'verified',
                openToExchange: true, isFixedPrice: false, warrantyBadge: '30-Day Engine Warranty',
                returnWindowDays: 5, usageDeclaration: 'personal_family', ownerCount: 1,
                inspectionScore: 9.2, hybridSohPct: null,
                paintMap: { hood: 'genuine', roof: 'genuine', front_left: 'genuine', front_right: 'genuine', rear_left: 'repainted', rear_right: 'genuine', trunk: 'genuine' },
                summary: { live_capture: true, chassis_match: true, trim_match: true, excise_status: 'mtmis_confirmed', jdm_auction: 'not_applicable' },
                hotspots: [
                    ['feature', 'exterior', 'LED Headlamps & DRLs', 'Factory bi-beam LED headlamps with daytime running lights.', 'lighting', 0, 74, 58, true],
                    ['feature', 'exterior', '16" Alloy Rims', 'Factory gunmetal multi-spoke alloy wheels with near-new tires.', 'wheels', 3, 62, 72, true],
                    ['feature', 'exterior', 'Reverse Camera & Trunk', 'Integrated rear-view camera with factory trunk garnish.', 'safety', 6, 52, 54, true],
                    ['proof_shot', 'exterior', 'Ignition-ON Odometer (11,200 km)', 'Verified ignition-ON cluster photo — no warning lights active.', 'odometer', 2, 48, 42, false],
                    ['proof_shot', 'exterior', 'Engine Bay Proof Shot', '1.6L Dual VVT-i engine bay — original seals intact.', 'engine', 1, 66, 48, false],
                ],
            },
            {
                slug: 'demo-daihatsu-rocky-g-hybrid-2023',
                ownerId: dealerOwners[1],
                dealerId: dealerIds[1],
                title: '2023 Daihatsu Rocky G Premium Hybrid (JDM)',
                make: 'Daihatsu', model: 'Rocky', variant: 'G Hybrid', year: 2023,
                body: 'crossover', city: 'Islamabad', regCity: 'Unregistered', price: 6_950_000, prevPrice: null,
                mileage: 18400, trans: 'cvt', fuel: 'hybrid', color: 'Pearl Black', cc: 1196,
                grade: '4.5', status: 'published', verify: 'verified',
                openToExchange: false, isFixedPrice: true, warrantyBadge: '90-Day Hybrid Warranty',
                returnWindowDays: 7, usageDeclaration: 'showroom_import', ownerCount: 1,
                inspectionScore: 9.5, hybridSohPct: 94,
                paintMap: { hood: 'genuine', roof: 'genuine', front_left: 'genuine', front_right: 'genuine', rear_left: 'genuine', rear_right: 'genuine', trunk: 'genuine' },
                summary: { live_capture: true, chassis_match: true, trim_match: true, jdm_auction: 'verified', auction_grade: '4.5', excise_status: 'unregistered_import' },
                hotspots: [
                    ['feature', 'exterior', 'Smart Assist Radar & Push Start', 'JDM G-grade safety suite with lane-keep and keyless entry.', 'safety', 0, 50, 52, true],
                    ['feature', 'exterior', '17" Two-Tone Alloy Wheels', 'Factory diamond-cut alloy wheels unique to the G trim.', 'wheels', 3, 35, 72, true],
                    ['proof_shot', 'exterior', 'JDM Grade 4.5 Auction Match', 'Master auction record verified: Grade 4.5 / Interior A / 18,120 km at auction.', 'document', 4, 55, 44, false],
                    ['proof_shot', 'exterior', 'Ignition-ON Odometer (18,400 km)', 'Consistent with verified Japanese auction mileage.', 'odometer', 9, 46, 43, false],
                ],
            },
            {
                slug: 'demo-honda-civic-rs-2024',
                ownerId: dealerOwners[3],
                dealerId: dealerIds[3],
                title: '2024 Honda Civic RS 1.5 Turbo',
                make: 'Honda', model: 'Civic', variant: 'RS 1.5 Turbo CVT', year: 2024,
                body: 'sedan', city: 'Rawalpindi', regCity: 'Islamabad', price: 9_650_000, prevPrice: null,
                mileage: 8900, trans: 'cvt', fuel: 'petrol', color: 'Meteoroid Gray', cc: 1498,
                grade: null, status: 'reserved', verify: 'partially_verified',
                openToExchange: true, isFixedPrice: false, warrantyBadge: null,
                returnWindowDays: null, usageDeclaration: 'personal_family', ownerCount: 1,
                inspectionScore: 8.8, hybridSohPct: null,
                paintMap: { hood: 'genuine', roof: 'genuine', front_left: 'genuine', front_right: 'putty', rear_left: 'genuine', rear_right: 'genuine', trunk: 'genuine' },
                summary: { live_capture: true, chassis_match: true, trim_match: true, excise_status: 'ocr_only' },
                hotspots: [
                    ['feature', 'exterior', 'Honda Sensing & Sunroof', 'Adaptive cruise, collision mitigation, and electric sunroof.', 'safety', 2, 52, 34, true],
                    ['feature', 'exterior', 'RS Matte Black Alloy Rims', '17" RS gloss-black alloys with red brake calipers.', 'wheels', 9, 64, 72, true],
                    ['proof_shot', 'exterior', 'Engine Bay (1.5L VTEC Turbo)', 'Original factory seals and turbo heat shield intact.', 'engine', 0, 54, 48, false],
                ],
            },
        ];

        for (const item of demo3d) {
            const { rows: [v3d] } = await client.query(
                `INSERT INTO vehicles_3d
                    (slug, owner_user_id, dealer_id, title, make, model, variant_name, model_year,
                     body_type, city, registration_city, registration_status, asking_price, mileage_km,
                     transmission, fuel_type, exterior_color, engine_cc, description, auction_grade,
                     status, verification_status, verification_summary, is_public_marketplace,
                     open_to_exchange, is_fixed_price, warranty_badge, return_window_days,
                     usage_declaration, owner_count, inspection_score, paint_map_json, hybrid_soh_pct,
                     published_at, is_demo)
                 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,true,$24,$25,$26,$27,$28,$29,$30,$31::jsonb,$32,now() - interval '6 days',true)
                 RETURNING id`,
                [
                    item.slug, item.ownerId, item.dealerId, item.title, item.make, item.model, item.variant,
                    item.year, item.body, item.city, item.regCity,
                    item.regCity === 'Unregistered' ? 'unregistered' : 'registered',
                    item.price, item.mileage, item.trans, item.fuel, item.color, item.cc,
                    'DEMO 3D Showroom vehicle seeded to demonstrate AutoLens v2.0 interactive 360° player, inspection paint map, history timeline and proof shots.',
                    item.grade, item.status, item.verify, JSON.stringify(item.summary),
                    item.openToExchange, item.isFixedPrice, item.warrantyBadge, item.returnWindowDays,
                    item.usageDeclaration, item.ownerCount, item.inspectionScore,
                    JSON.stringify(item.paintMap), item.hybridSohPct,
                ]
            );
            for (let fi = 0; fi < 12; fi += 1) {
                const img = fi % 2 === 0 ? '/images/hero-cars.jpg' : '/images/car-keys.jpg';
                await client.query(
                    `INSERT INTO vehicle_spin_frames (vehicle_id, frame_index, angle_deg, preview_url, high_res_url)
                     VALUES ($1, $2, $3, $4, $4)`,
                    [v3d.id, fi, fi * 30, img]
                );
            }
            await client.query(
                `INSERT INTO vehicle_interior_panoramas (vehicle_id, panorama_url, preview_url, default_yaw, default_pitch)
                 VALUES ($1, '/images/hero-dashboard.jpg', '/images/hero-dashboard.jpg', 0, 0)`,
                [v3d.id]
            );
            for (let hi = 0; hi < item.hotspots.length; hi += 1) {
                const [hType, vMode, title, desc, cat, frameIdx, xPct, yPct, editable] = item.hotspots[hi];
                await client.query(
                    `INSERT INTO vehicle_hotspots
                        (vehicle_id, hotspot_type, view_mode, title, description, category, frame_index, x_pct, y_pct, closeup_url, is_editable, sort_order)
                     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'/images/hero-dashboard.jpg',$10,$11)`,
                    [v3d.id, hType, vMode, title, desc, cat, frameIdx, xPct, yPct, editable, hi]
                );
            }
            if (item.prevPrice) {
                const dropPct = Number((((item.prevPrice - item.price) / item.prevPrice) * 100).toFixed(2));
                await client.query(
                    `INSERT INTO vehicle_price_history (vehicle_id, old_price, new_price, drop_pct)
                     VALUES ($1, $2, $3, $4)`,
                    [v3d.id, item.prevPrice, item.price, dropPct]
                );
            }
            await client.query(
                `INSERT INTO vehicle_history_events (vehicle_id, event_type, event_date, mileage_km, title, source_label, verified)
                 VALUES ($1, 'listed', current_date - 6, $2, 'Initial 3D Live Capture & Listing', 'AutoLens Capture', true)`,
                [v3d.id, item.mileage]
            );
            await client.query(
                `INSERT INTO inspection_reports
                    (vehicle_id, inspector_user_id, overall_score, categories_json, paint_map_json, tire_condition, hybrid_soh_pct, summary_notes)
                 VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, 'good', $6, 'DEMO 200-point inspection summary.')`,
                [
                    v3d.id, item.ownerId, item.inspectionScore,
                    JSON.stringify({ engine: 9.2, body: 9.0, interior: 9.5, suspension: 9.1, electrical: 9.3, tyres: 8.8 }),
                    JSON.stringify(item.paintMap),
                    item.hybridSohPct,
                ]
            );
        }

        await client.query('COMMIT');
        log(`[seed] AutoLens v2.0 DEMO data ready: ${BRANDS.length} brands, ${CATALOGUE.length} models, ${dealers.length} dealers, ${demo3d.length} 3D vehicles.`);
        if (createdAccounts > 0) {
            log(`[seed] ${createdAccounts} demo account(s) created (*@autolens.test). Password: ${configured ? '(value of SEED_DEMO_PASSWORD)' : generated}`);
        }
    } catch (err) {
        await client.query('ROLLBACK');
        throw err;
    } finally {
        client.release();
    }
}

module.exports = { seedDemo, CATALOGUE, DEALERS };

if (require.main === module) {
    const pool = require('../db');
    seedDemo(pool)
        .then(() => pool.end())
        .catch(async (err) => {
            console.error('[seed] failed:', err.message);
            await pool.end().catch(() => {});
            process.exit(1);
        });
}
