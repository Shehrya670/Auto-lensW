/**
 * DriveDeal DEMO seed — safe to rerun.
 *
 * Everything created here is flagged is_demo = true. Dealer names carry a
 * "(Demo)" suffix, and every ex-factory price is labelled as an illustrative
 * DEMO value rather than an official price. Nothing here represents a real
 * business or a real, current price.
 *
 * Rerun behaviour:
 *   - brands / models / variants / demo users / demo dealers are upserted
 *     (their IDs stay stable),
 *   - demo inventory, offers, enquiries, quotations and reviews are deleted and
 *     recreated so offer expiry dates stay in the future,
 *   - rows that are not demo rows are never modified.
 *
 * Demo account passwords: SEED_DEMO_PASSWORD if set, otherwise a random
 * password is generated and printed once, when the accounts are first created.
 */
const crypto = require('crypto');
const bcrypt = require('bcryptjs');

const PRICE_SOURCE = 'DEMO — illustrative value for the competition MVP, not an official price';

const BRANDS = ['Toyota', 'Honda', 'Suzuki', 'Kia', 'Hyundai', 'Changan', 'Haval'];

// [brand, model, body_type, launch_year, [variants]]
// variant: [name, year, engine, cc, transmission, fuel, seats, demo_price_pkr, features[]]
const CATALOGUE = [
    ['Toyota', 'Corolla', 'sedan', 2014, [
        ['Altis 1.6 X CVT', 2025, '1.6L Dual VVT-i', 1598, 'cvt', 'petrol', 5, 6_700_000, ['Push start', 'Climate control', 'Reverse camera']],
        ['Altis Grande 1.8 CVT', 2025, '1.8L Dual VVT-i', 1798, 'cvt', 'petrol', 5, 7_600_000, ['Leather seats', 'Sunroof', 'Cruise control']],
    ]],
    ['Toyota', 'Yaris', 'sedan', 2020, [
        ['GLi 1.3 MT', 2025, '1.3L Dual VVT-i', 1329, 'manual', 'petrol', 5, 4_600_000, ['Power windows', 'Touch infotainment']],
        ['ATIV X 1.5 CVT', 2025, '1.5L Dual VVT-i', 1496, 'cvt', 'petrol', 5, 5_500_000, ['Push start', 'Alloy wheels', 'Climate control']],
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
        ['GL 1.2 MT', 2025, '1.2L K12', 1197, 'manual', 'petrol', 5, 4_300_000, ['Touch infotainment', 'Dual airbags']],
        ['GLX 1.2 CVT', 2025, '1.2L K12', 1197, 'cvt', 'petrol', 5, 4_900_000, ['Push start', 'Alloy wheels', 'Reverse camera']],
    ]],
    ['Kia', 'Sportage', 'suv', 2019, [
        ['Alpha 2.0 AT', 2025, '2.0L MPi', 1999, 'automatic', 'petrol', 5, 8_300_000, ['Panoramic sunroof', 'Reverse camera']],
        ['AWD 2.0 AT', 2025, '2.0L MPi', 1999, 'automatic', 'petrol', 5, 9_400_000, ['All-wheel drive', 'Ventilated seats', 'Power tailgate']],
    ]],
    ['Hyundai', 'Tucson', 'suv', 2020, [
        ['FWD GLS Sport 2.0 AT', 2025, '2.0L MPi', 1999, 'automatic', 'petrol', 5, 8_200_000, ['Smart key', 'Rear camera', 'Climate control']],
        ['AWD Ultimate 2.0 AT', 2025, '2.0L MPi', 1999, 'automatic', 'petrol', 5, 9_300_000, ['All-wheel drive', 'Panoramic sunroof', 'Lane keep assist']],
    ]],
    ['Changan', 'Alsvin', 'sedan', 2021, [
        ['1.3 Comfort MT', 2025, '1.3L DOHC', 1300, 'manual', 'petrol', 5, 4_100_000, ['Touch infotainment', 'Dual airbags']],
        ['1.5 Lumiere DCT', 2025, '1.5L DOHC', 1500, 'dct', 'petrol', 5, 4_900_000, ['Sunroof', 'Push start', 'Cruise control']],
    ]],
    ['Haval', 'H6', 'suv', 2021, [
        ['1.5T HEV', 2025, '1.5L Turbo Hybrid', 1497, 'dct', 'hybrid', 5, 10_900_000, ['360° camera', 'Adaptive cruise', 'Hybrid drivetrain']],
        ['2.0T AWD', 2025, '2.0L Turbo', 1967, 'dct', 'petrol', 5, 11_200_000, ['All-wheel drive', 'Head-up display', 'Panoramic sunroof']],
    ]],
];

// key, business name, city, address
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

const PAYMENT_TERMS = [
    'Full payment by pay order before delivery',
    'Booking now, balance on delivery by pay order',
    'Booking now, 50% at invoicing, balance on delivery',
    'Bank financing accepted (partner banks)',
];

const slugify = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const roundTo = (n, step) => Math.round(n / step) * step;

// Deterministic PRNG so every rerun produces identical demo offers.
function mulberry32(seed) {
    let a = seed;
    return () => {
        a |= 0; a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

async function seedDemo(pool, { log = console.log } = {}) {
    const client = await pool.connect();
    const rand = mulberry32(20261201);
    const pick = (arr) => arr[Math.floor(rand() * arr.length)];
    const chance = (p) => rand() < p;

    try {
        await client.query('BEGIN');

        // ── Accounts ────────────────────────────────────────────────────────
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
            buyerIds.push(await upsertUser(`${key}@drivedeal.test`, name, 'buyer', city));
        }
        await upsertUser('admin@drivedeal.test', 'Demo Administrator', 'admin', 'Islamabad');

        // ── Catalogue ───────────────────────────────────────────────────────
        const brandIds = {};
        for (const name of BRANDS) {
            const { rows } = await client.query(
                `INSERT INTO car_brands (name, slug) VALUES ($1, $2)
                 ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
                [name, slugify(name)]
            );
            brandIds[name] = rows[0].id;
        }

        const variants = []; // { id, price }
        for (const [brand, model, bodyType, launchYear, modelVariants] of CATALOGUE) {
            const modelSlug = slugify(`${brand} ${model}`);
            const { rows: [m] } = await client.query(
                `INSERT INTO car_models (brand_id, name, slug, body_type, launch_year)
                 VALUES ($1, $2, $3, $4, $5)
                 ON CONFLICT (slug) DO UPDATE
                    SET name = EXCLUDED.name, body_type = EXCLUDED.body_type, launch_year = EXCLUDED.launch_year
                 RETURNING id`,
                [brandIds[brand], model, modelSlug, bodyType, launchYear]
            );
            for (const [name, year, engine, cc, transmission, fuel, seats, price, features] of modelVariants) {
                const specifications = {
                    features,
                    safety: ['ABS', 'Dual front airbags'].concat(price > 8_000_000 ? ['Stability control', '6 airbags'] : []),
                    dimensions: null, // not provided in demo data
                };
                const { rows: [v] } = await client.query(
                    `INSERT INTO car_variants (model_id, variant_name, slug, model_year, engine, engine_cc,
                        transmission, fuel_type, seating_capacity, ex_factory_price, price_source,
                        price_is_demo, specifications)
                     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,true,$12)
                     ON CONFLICT (slug) DO UPDATE SET
                        variant_name = EXCLUDED.variant_name, engine = EXCLUDED.engine,
                        engine_cc = EXCLUDED.engine_cc, transmission = EXCLUDED.transmission,
                        fuel_type = EXCLUDED.fuel_type, seating_capacity = EXCLUDED.seating_capacity,
                        ex_factory_price = EXCLUDED.ex_factory_price, price_source = EXCLUDED.price_source,
                        price_is_demo = true, specifications = EXCLUDED.specifications
                     RETURNING id`,
                    [m.id, name, slugify(`${brand} ${model} ${name} ${year}`), year, engine, cc,
                     transmission, fuel, seats, price, PRICE_SOURCE, JSON.stringify(specifications)]
                );
                variants.push({ id: v.id, price });
            }
        }

        // ── Dealers ─────────────────────────────────────────────────────────
        const dealers = []; // { id, city }
        for (const [key, businessName, city, address] of DEALERS) {
            const ownerId = await upsertUser(`${key}@drivedeal.test`, `${businessName} Owner`, 'dealer', city);
            const { rows: [d] } = await client.query(
                `INSERT INTO dealers (owner_user_id, business_name, slug, owner_name, description, phone, email,
                    address, city, dealership_type, verification_status, verification_notes, verified_at, is_demo)
                 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'independent','verified',$10, now(), true)
                 ON CONFLICT (slug) DO UPDATE SET
                    business_name = EXCLUDED.business_name, city = EXCLUDED.city, address = EXCLUDED.address,
                    is_demo = true
                 RETURNING id`,
                [ownerId, businessName, slugify(businessName), `${businessName} Owner`,
                 'Fictional dealership created for DriveDeal demo data. Not a real business.',
                 '+92 300 0000000', `${key}@drivedeal.test`, address, city,
                 'DEMO: auto-approved by seed script. No real documents were reviewed.']
            );
            dealers.push({ id: d.id, city, ownerId });
        }
        const dealerIds = dealers.map((d) => d.id);
        const dealerOwners = dealers.map((d) => d.ownerId);

        // ── Reset demo activity (only rows belonging to demo dealers) ───────
        await client.query('DELETE FROM dealer_reviews WHERE dealer_id = ANY($1)', [dealerIds]);
        await client.query('DELETE FROM enquiries WHERE dealer_id = ANY($1)', [dealerIds]); // cascades quotations
        await client.query('DELETE FROM dealer_offers WHERE dealer_id = ANY($1)', [dealerIds]);
        await client.query('DELETE FROM dealer_inventory WHERE dealer_id = ANY($1)', [dealerIds]);

        // ── Inventory + offers ──────────────────────────────────────────────
        const offers = []; // { id, dealerId, variantId, total }
        for (let vi = 0; vi < variants.length; vi += 1) {
            const variant = variants[vi];
            const offerCount = 2 + (vi % 3); // 2–4 offers per variant
            for (let k = 0; k < offerCount; k += 1) {
                const dealer = dealers[(vi + k * 2) % dealers.length];
                const P = variant.price;

                const availability = pick(['in_stock', 'in_stock', 'incoming', 'on_order']);
                const delivery = chance(0.12) ? null
                    : availability === 'in_stock' ? Math.floor(rand() * 4)
                    : availability === 'incoming' ? 10 + Math.floor(rand() * 12)
                    : 30 + Math.floor(rand() * 46);
                const stock = availability === 'in_stock' ? 1 + Math.floor(rand() * 4) : 0;

                const { rows: [inv] } = await client.query(
                    `INSERT INTO dealer_inventory (dealer_id, variant_id, colour, stock_quantity,
                        availability_status, delivery_estimate_days)
                     VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
                    [dealer.id, variant.id, pick(['Any', 'White', 'Silver', 'Grey', 'Black']), stock, availability, delivery]
                );

                const base = P + roundTo(P * pick([0, 0, 0.005, 0.01, 0.02]), 1000);
                const discount = chance(0.15) ? null : pick([0, 0, 25_000, 50_000, 75_000, 100_000]);
                const additional = chance(0.1) ? null : roundTo(15_000 + rand() * 20_000, 1000);
                const insurance = chance(0.15) ? null : roundTo(P * (0.015 + rand() * 0.007), 1000);
                const registration = chance(0.2) ? null : roundTo(P * (0.01 + rand() * 0.02), 1000);
                const other = chance(0.5) ? 0 : chance(0.3) ? null : 12_000;
                const booking = chance(0.1) ? null : roundTo(base * pick([0.1, 0.2, 0.25, 0.5]), 100_000);
                const refundable = chance(0.15) ? null : chance(0.6);

                const { rows: [o] } = await client.query(
                    `INSERT INTO dealer_offers (dealer_id, inventory_id, variant_id, city, base_price,
                        discount_amount, additional_charges, insurance_cost, registration_cost, other_costs,
                        other_costs_note, booking_amount, booking_refundable, payment_terms, refund_policy,
                        availability_status, delivery_estimate_days, offer_expiry, status,
                        verification_status, is_sponsored, is_demo)
                     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,
                             now() + make_interval(days => $18), 'published', 'unverified', $19, true)
                     RETURNING id`,
                    [dealer.id, inv.id, variant.id, dealer.city, base, discount, additional, insurance,
                     registration, other, other ? 'Number plates and floor mats' : null, booking, refundable,
                     pick(PAYMENT_TERMS),
                     refundable === null ? null : refundable
                        ? 'Booking refundable in full before invoicing'
                        : 'Booking non-refundable once the order is placed',
                     availability, delivery, 7 + Math.floor(rand() * 24),
                     vi === 0 && k === 1] // exactly one sponsored offer, to demonstrate labelling
                );
                offers.push({ id: o.id, dealerId: dealer.id, variantId: variant.id, total: base - (discount || 0) });
            }
        }

        // ── Reviews: first two dealers have enough history for a reliability score ──
        for (let di = 0; di < 2; di += 1) {
            for (let bi = 0; bi < buyerIds.length; bi += 1) {
                await client.query(
                    `INSERT INTO dealer_reviews (buyer_id, dealer_id, rating, review, purchase_verified)
                     VALUES ($1,$2,$3,$4,false)`,
                    [buyerIds[bi], dealerIds[di], di === 0 ? 5 - (bi % 2) : 4 - (bi % 3 === 0 ? 1 : 0),
                     'DEMO review generated by the seed script.']
                );
            }
        }

        // ── Enquiries & quotations ──────────────────────────────────────────
        let quoteNo = 1;
        for (let i = 0; i < offers.length; i += 2) {
            const offer = offers[i];
            const k = i / 2; // enquiry number
            const buyerId = buyerIds[k % buyerIds.length];
            // Mix of new / responded / quoted for every demo buyer.
            const responded = Math.floor(k / buyerIds.length) % 3 !== 2;
            const quoted = responded && Math.floor(k / buyerIds.length) % 3 === 0;
            const { rows: [enq] } = await client.query(
                `INSERT INTO enquiries (buyer_id, dealer_id, variant_id, offer_id, enquiry_type, message,
                    status, responded_at, dealer_response, created_at)
                 VALUES ($1,$2,$3,$4,'quotation',$5,$6,
                         CASE WHEN $7::boolean THEN now() - make_interval(days => $9) + make_interval(hours => $10) END,
                         $8, now() - make_interval(days => $9))
                 RETURNING id`,
                [buyerId, offer.dealerId, offer.variantId, offer.id,
                 'DEMO enquiry: please share your final on-road price and delivery date.',
                 quoted ? 'quoted' : responded ? 'responded' : 'new',
                 responded,
                 !responded ? null : quoted
                    ? 'DEMO reply: quotation attached. The price is held until the date shown.'
                    : 'DEMO reply: this car is available. Visit the showroom or reply to book a test drive.',
                 1 + (k % 9), 2 + (k * 7) % 20]
            );
            if (quoted) {
                await client.query(
                    `INSERT INTO quotations (enquiry_id, dealer_id, buyer_id, offer_id, quotation_number,
                        total_cost, cost_breakdown, terms, valid_until)
                     VALUES ($1,$2,$3,$4,$5,$6,$7,$8, now() + interval '10 days')`,
                    [enq.id, offer.dealerId, buyerId, offer.id,
                     `DEMO-Q-${String(quoteNo++).padStart(4, '0')}`, offer.total,
                     JSON.stringify({ note: 'DEMO quotation', vehicle_price: offer.total }),
                     'DEMO quotation — not a real commercial offer.']
                );
            }
        }

        // ── Demo 3D Showrooms (Phase 1 — Module B) ──────────────────────────
        const hasVehicles3d = await client.query(`SELECT to_regclass('public.vehicles_3d') AS tbl`);
        if (hasVehicles3d.rows[0]?.tbl) {
            await client.query('DELETE FROM vehicles_3d WHERE is_demo = true');
            const demo3d = [
                {
                    slug: 'demo-toyota-corolla-altis-2025',
                    ownerId: dealerOwners[0],
                    dealerId: dealerIds[0],
                    title: '2025 Toyota Corolla Altis 1.6 X CVT',
                    make: 'Toyota', model: 'Corolla', variant: 'Altis 1.6 X CVT', year: 2025,
                    body: 'sedan', city: 'Islamabad', regCity: 'Islamabad', price: 6_700_000,
                    mileage: 11200, trans: 'cvt', fuel: 'petrol', color: 'Super White', cc: 1598,
                    grade: null, status: 'published', verify: 'verified',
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
                    body: 'crossover', city: 'Islamabad', regCity: 'Unregistered', price: 6_950_000,
                    mileage: 18400, trans: 'cvt', fuel: 'hybrid', color: 'Pearl Black', cc: 1196,
                    grade: '4.5', status: 'published', verify: 'verified',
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
                    body: 'sedan', city: 'Rawalpindi', regCity: 'Islamabad', price: 9_650_000,
                    mileage: 8900, trans: 'cvt', fuel: 'petrol', color: 'Meteoroid Gray', cc: 1498,
                    grade: null, status: 'reserved', verify: 'partially_verified',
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
                         status, verification_status, verification_summary, is_public_marketplace, is_demo)
                     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,true,true)
                     RETURNING id`,
                    [
                        item.slug, item.ownerId, item.dealerId, item.title, item.make, item.model, item.variant,
                        item.year, item.body, item.city, item.regCity,
                        item.regCity === 'Unregistered' ? 'unregistered' : 'registered',
                        item.price, item.mileage, item.trans, item.fuel, item.color, item.cc,
                        'DEMO 3D Showroom vehicle seeded to demonstrate AutoLens interactive 360° player, hotspots and proof shots.',
                        item.grade, item.status, item.verify, JSON.stringify(item.summary),
                    ]
                );
                // 12-angle exterior spin frames (30° increments)
                for (let fi = 0; fi < 12; fi += 1) {
                    const angle = fi * 30;
                    const img = fi % 2 === 0 ? '/images/hero-cars.jpg' : '/images/car-keys.jpg';
                    await client.query(
                        `INSERT INTO vehicle_spin_frames (vehicle_id, frame_index, angle_deg, preview_url, high_res_url)
                         VALUES ($1, $2, $3, $4, $4)`,
                        [v3d.id, fi, angle, img]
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
            }
        }

        await client.query('COMMIT');

        log(`[seed] DEMO data ready: ${BRANDS.length} brands, ${CATALOGUE.length} models, ` +
            `${variants.length} variants, ${dealers.length} dealers, ${offers.length} offers`);
        if (createdAccounts > 0) {
            log(`[seed] ${createdAccounts} demo account(s) created (*@drivedeal.test). Password: ` +
                (configured ? '(value of SEED_DEMO_PASSWORD)' : generated));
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
