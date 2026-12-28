/**
 * AutoLens v2.0 Core [MVP] Transaction & Deal Flow Routers:
 *   - savedVehiclesRouter  -> /api/saved-vehicles
 *   - chatRouter           -> /api/chat
 *   - offersRouter         -> /api/offers
 *   - bookingsRouter       -> /api/bookings
 *   - checklistRouter      -> /api/deals
 *   - financeRouter        -> /api/finance
 */
const express = require('express');
const { body, param } = require('express-validator');
const pool = require('../db');
const { authMiddleware } = require('../middleware/auth');
const { notify, audit } = require('../middleware/dealer');
const { validate } = require('../middleware/validate');
const { calculateCarFinance, calculateMonthlyTco } = require('../services/financeCalculator');
const { detectScamSignals } = require('../services/aiConciergeService');
const { generateOfferSummaryPdfBuffer } = require('../services/qrPdfService');

// ── 1. Saved 3D Vehicles Shortlist (/api/saved-vehicles) ─────────────────────
const savedVehiclesRouter = express.Router();
savedVehiclesRouter.use(authMiddleware);

savedVehiclesRouter.get('/ids', async (req, res) => {
    const { rows } = await pool.query(
        'SELECT vehicle_id FROM saved_vehicles_3d WHERE user_id = $1',
        [req.user.id]
    );
    return res.json({ success: true, ids: rows.map((r) => Number(r.vehicle_id)) });
});

savedVehiclesRouter.get('/', async (req, res) => {
    const { rows } = await pool.query(
        `SELECT v.id, v.slug, v.title, v.make, v.model, v.model_year, v.city,
                v.asking_price, v.mileage_km, v.auction_grade, v.status, v.verification_status,
                v.is_fixed_price, v.open_to_exchange, s.created_at AS saved_at,
                (SELECT COALESCE(f.studio_url, f.masked_url, f.preview_url)
                 FROM vehicle_spin_frames f WHERE f.vehicle_id = v.id
                 ORDER BY f.frame_index ASC LIMIT 1) AS hero_image
         FROM saved_vehicles_3d s
         JOIN vehicles_3d v ON v.id = s.vehicle_id
         WHERE s.user_id = $1
         ORDER BY s.created_at DESC`,
        [req.user.id]
    );
    return res.json({
        success: true,
        vehicles: rows.map((r) => ({ ...r, asking_price: Number(r.asking_price) })),
    });
});

savedVehiclesRouter.post('/:vehicleId', [param('vehicleId').isInt({ min: 1 }).toInt()], validate, async (req, res) => {
    const exists = await pool.query('SELECT id FROM vehicles_3d WHERE id = $1', [req.valid.vehicleId]);
    if (!exists.rows.length) return res.status(404).json({ success: false, error: 'Vehicle not found' });
    await pool.query(
        'INSERT INTO saved_vehicles_3d (user_id, vehicle_id) VALUES ($1, $2) ON CONFLICT (user_id, vehicle_id) DO NOTHING',
        [req.user.id, req.valid.vehicleId]
    );
    return res.status(201).json({ success: true });
});

savedVehiclesRouter.delete('/:vehicleId', [param('vehicleId').isInt({ min: 1 }).toInt()], validate, async (req, res) => {
    await pool.query(
        'DELETE FROM saved_vehicles_3d WHERE user_id = $1 AND vehicle_id = $2',
        [req.user.id, req.valid.vehicleId]
    );
    return res.json({ success: true });
});

// ── 2. Privacy-First In-App Chat (/api/chat) ─────────────────────────────────
const chatRouter = express.Router();
chatRouter.use(authMiddleware);

chatRouter.get('/threads', async (req, res) => {
    const { rows } = await pool.query(
        `SELECT t.*, v.slug AS vehicle_slug, v.title AS vehicle_title, v.asking_price, v.phone_privacy,
                ub.name AS buyer_name, us.name AS seller_name,
                CASE WHEN t.buyer_user_id = $1 THEN 'buyer' ELSE 'seller' END AS my_role,
                (SELECT m.body FROM vehicle_chat_messages m WHERE m.thread_id = t.id ORDER BY m.created_at DESC LIMIT 1) AS last_message,
                (SELECT COUNT(*)::int FROM vehicle_chat_messages m
                 WHERE m.thread_id = t.id AND m.sender_user_id <> $1 AND m.read_at IS NULL) AS unread_count
         FROM vehicle_chat_threads t
         JOIN vehicles_3d v ON v.id = t.vehicle_id
         JOIN users ub ON ub.id = t.buyer_user_id
         JOIN users us ON us.id = t.seller_user_id
         WHERE t.buyer_user_id = $1 OR t.seller_user_id = $1
         ORDER BY t.last_message_at DESC`,
        [req.user.id]
    );
    return res.json({
        success: true,
        threads: rows.map((r) => ({ ...r, asking_price: Number(r.asking_price) })),
    });
});

chatRouter.post(
    '/threads',
    [
        body('vehicle_id').isInt({ min: 1 }).toInt(),
        body('message').optional({ values: 'falsy' }).isString().trim().isLength({ min: 1, max: 1000 }),
    ],
    validate,
    async (req, res) => {
        const vRes = await pool.query(
            'SELECT id, title, owner_user_id FROM vehicles_3d WHERE id = $1',
            [req.valid.vehicle_id]
        );
        if (!vRes.rows.length) return res.status(404).json({ success: false, error: 'Vehicle not found' });
        const vehicle = vRes.rows[0];
        if (Number(vehicle.owner_user_id) === Number(req.user.id)) {
            return res.status(400).json({ success: false, error: 'You cannot start a buyer chat on your own listing.' });
        }

        const { rows: [thread] } = await pool.query(
            `INSERT INTO vehicle_chat_threads (vehicle_id, buyer_user_id, seller_user_id)
             VALUES ($1, $2, $3)
             ON CONFLICT (vehicle_id, buyer_user_id) DO UPDATE SET last_message_at = now()
             RETURNING *`,
            [vehicle.id, req.user.id, vehicle.owner_user_id]
        );

        let message = null;
        if (req.valid.message) {
            const scamWarning = detectScamSignals(req.valid.message);
            const mRes = await pool.query(
                `INSERT INTO vehicle_chat_messages (thread_id, sender_user_id, body, message_type, scam_warning)
                 VALUES ($1, $2, $3, 'text', $4)
                 RETURNING *`,
                [thread.id, req.user.id, req.valid.message, scamWarning]
            );
            message = mRes.rows[0];
            await notify(
                vehicle.owner_user_id,
                'New Buyer Message',
                `Someone asked about ${vehicle.title}: "${req.valid.message.slice(0, 80)}"`,
                '/buyer/messages'
            );
        }

        return res.status(201).json({ success: true, thread, message });
    }
);

chatRouter.get('/threads/:id/messages', [param('id').isInt({ min: 1 }).toInt()], validate, async (req, res) => {
    const tRes = await pool.query(
        `SELECT t.*, v.title AS vehicle_title, v.slug AS vehicle_slug, v.phone_privacy,
                us.phone AS seller_phone, us.whatsapp_number AS seller_whatsapp
         FROM vehicle_chat_threads t
         JOIN vehicles_3d v ON v.id = t.vehicle_id
         JOIN users us ON us.id = t.seller_user_id
         WHERE t.id = $1 AND (t.buyer_user_id = $2 OR t.seller_user_id = $2)`,
        [req.valid.id, req.user.id]
    );
    if (!tRes.rows.length) return res.status(404).json({ success: false, error: 'Conversation not found' });
    const thread = tRes.rows[0];

    await pool.query(
        'UPDATE vehicle_chat_messages SET read_at = now() WHERE thread_id = $1 AND sender_user_id <> $2 AND read_at IS NULL',
        [thread.id, req.user.id]
    );

    const { rows: messages } = await pool.query(
        `SELECT m.*, u.name AS sender_name
         FROM vehicle_chat_messages m
         JOIN users u ON u.id = m.sender_user_id
         WHERE m.thread_id = $1
         ORDER BY m.created_at ASC`,
        [thread.id]
    );

    const canSeePhone = !thread.phone_privacy || thread.phone_reveal_approved || Number(thread.seller_user_id) === Number(req.user.id);
    return res.json({
        success: true,
        thread: {
            ...thread,
            seller_phone: canSeePhone ? thread.seller_phone : null,
            seller_whatsapp: canSeePhone ? thread.seller_whatsapp : null,
            phone_hidden_by_privacy: !canSeePhone,
        },
        messages,
        safety_notice: 'Never send advance token money via JazzCash, EasyPaisa, or bank transfer before physically inspecting the car and verifying original documents.',
    });
});

chatRouter.post(
    '/threads/:id/messages',
    [
        param('id').isInt({ min: 1 }).toInt(),
        body('body').isString().trim().isLength({ min: 1, max: 1000 }).withMessage('Message cannot be empty'),
    ],
    validate,
    async (req, res) => {
        const tRes = await pool.query(
            `SELECT t.*, v.title AS vehicle_title
             FROM vehicle_chat_threads t
             JOIN vehicles_3d v ON v.id = t.vehicle_id
             WHERE t.id = $1 AND (t.buyer_user_id = $2 OR t.seller_user_id = $2)`,
            [req.valid.id, req.user.id]
        );
        if (!tRes.rows.length) return res.status(404).json({ success: false, error: 'Conversation not found' });
        const thread = tRes.rows[0];
        const scamWarning = detectScamSignals(req.valid.body);

        const { rows: [msg] } = await pool.query(
            `INSERT INTO vehicle_chat_messages (thread_id, sender_user_id, body, message_type, scam_warning)
             VALUES ($1, $2, $3, 'text', $4)
             RETURNING *`,
            [thread.id, req.user.id, req.valid.body, scamWarning]
        );
        await pool.query('UPDATE vehicle_chat_threads SET last_message_at = now() WHERE id = $1', [thread.id]);

        const recipientId = Number(thread.buyer_user_id) === Number(req.user.id) ? thread.seller_user_id : thread.buyer_user_id;
        await notify(recipientId, 'New Message', `${thread.vehicle_title}: ${req.valid.body.slice(0, 80)}`, '/buyer/messages');

        return res.status(201).json({ success: true, message: msg, scam_warning: scamWarning });
    }
);

chatRouter.post('/threads/:id/approve-phone', [param('id').isInt({ min: 1 }).toInt()], validate, async (req, res) => {
    const { rows } = await pool.query(
        `UPDATE vehicle_chat_threads
         SET phone_reveal_approved = true
         WHERE id = $1 AND seller_user_id = $2
         RETURNING *`,
        [req.valid.id, req.user.id]
    );
    if (!rows.length) return res.status(404).json({ success: false, error: 'Thread not found or seller-only action' });
    return res.json({ success: true, thread: rows[0] });
});

// ── 3. Structured Make an Offer / Counter-Offer / Exchange (/api/offers) ─────
const offersRouter = express.Router();
offersRouter.use(authMiddleware);

offersRouter.get('/mine', async (req, res) => {
    const { rows } = await pool.query(
        `SELECT o.*, v.slug AS vehicle_slug, v.title AS vehicle_title, v.asking_price, v.city,
                ub.name AS buyer_name, us.name AS seller_name,
                CASE WHEN o.buyer_user_id = $1 THEN 'buyer' ELSE 'seller' END AS my_role,
                EXISTS (SELECT 1 FROM transfer_checklists tc WHERE tc.offer_id = o.id) AS has_checklist
         FROM vehicle_offers o
         JOIN vehicles_3d v ON v.id = o.vehicle_id
         JOIN users ub ON ub.id = o.buyer_user_id
         JOIN users us ON us.id = o.seller_user_id
         WHERE o.buyer_user_id = $1 OR o.seller_user_id = $1
         ORDER BY o.updated_at DESC`,
        [req.user.id]
    );
    return res.json({
        success: true,
        offers: rows.map((r) => ({
            ...r,
            asking_price: Number(r.asking_price),
            offered_price: Number(r.offered_price),
            counter_price: r.counter_price !== null ? Number(r.counter_price) : null,
        })),
    });
});

offersRouter.post(
    '/',
    [
        body('vehicle_id').isInt({ min: 1 }).toInt(),
        body('offered_price').isInt({ min: 50000, max: 1e11 }).toInt(),
        body('exchange_vehicle_id').optional({ values: 'null' }).isInt({ min: 1 }).toInt(),
        body('exchange_note').optional({ values: 'falsy' }).isString().trim().isLength({ max: 300 }),
        body('message').optional({ values: 'falsy' }).isString().trim().isLength({ max: 500 }),
    ],
    validate,
    async (req, res) => {
        const vRes = await pool.query(
            'SELECT id, title, owner_user_id, status, is_fixed_price, open_to_exchange FROM vehicles_3d WHERE id = $1',
            [req.valid.vehicle_id]
        );
        if (!vRes.rows.length) return res.status(404).json({ success: false, error: 'Vehicle not found' });
        const vehicle = vRes.rows[0];
        if (vehicle.status !== 'published') {
            return res.status(409).json({ success: false, error: `Vehicle is currently ${vehicle.status}.` });
        }
        if (vehicle.is_fixed_price) {
            return res.status(409).json({
                success: false,
                code: 'NO_HAGGLE_FIXED_PRICE',
                error: 'This listing uses a No-Haggle Fixed Price. Negotiation offers are disabled.',
            });
        }
        if (Number(vehicle.owner_user_id) === Number(req.user.id)) {
            return res.status(400).json({ success: false, error: 'You cannot submit an offer on your own car.' });
        }

        const { rows: [offer] } = await pool.query(
            `INSERT INTO vehicle_offers
                (vehicle_id, buyer_user_id, seller_user_id, offered_price, exchange_vehicle_id, exchange_note, message, valid_until)
             VALUES ($1, $2, $3, $4, $5, $6, $7, now() + interval '72 hours')
             RETURNING *`,
            [
                vehicle.id,
                req.user.id,
                vehicle.owner_user_id,
                req.valid.offered_price,
                req.valid.exchange_vehicle_id || null,
                req.valid.exchange_note || null,
                req.valid.message || null,
            ]
        );

        await notify(
            vehicle.owner_user_id,
            'New Offer Received',
            `Offer of PKR ${Number(offer.offered_price).toLocaleString('en-US')} on ${vehicle.title}.`,
            '/buyer/deals'
        );
        await audit(req.user.id, 'offer.created', 'vehicle_3d', vehicle.id, { offer_id: offer.id, offered_price: Number(offer.offered_price) });

        return res.status(201).json({
            success: true,
            offer: { ...offer, offered_price: Number(offer.offered_price) },
        });
    }
);

offersRouter.post(
    '/:id/respond',
    [
        param('id').isInt({ min: 1 }).toInt(),
        body('action').isIn(['accept', 'counter', 'decline', 'withdraw']),
        body('counter_price').optional({ values: 'null' }).isInt({ min: 50000, max: 1e11 }).toInt(),
    ],
    validate,
    async (req, res) => {
        const { rows } = await pool.query(
            'SELECT o.*, v.title AS vehicle_title FROM vehicle_offers o JOIN vehicles_3d v ON v.id = o.vehicle_id WHERE o.id = $1',
            [req.valid.id]
        );
        if (!rows.length) return res.status(404).json({ success: false, error: 'Offer not found' });
        const offer = rows[0];
        const isSeller = Number(offer.seller_user_id) === Number(req.user.id);
        const isBuyer = Number(offer.buyer_user_id) === Number(req.user.id);
        if (!isSeller && !isBuyer) return res.status(403).json({ success: false, error: 'Not authorized' });

        const { action, counter_price } = req.valid;
        if (action === 'withdraw' && !isBuyer) return res.status(403).json({ success: false, error: 'Only buyer can withdraw' });
        if (['decline', 'counter'].includes(action) && !isSeller) return res.status(403).json({ success: false, error: 'Only seller can counter or decline' });
        if (action === 'accept' && offer.status === 'pending' && !isSeller) return res.status(403).json({ success: false, error: 'Only seller can accept a pending offer' });
        if (action === 'accept' && offer.status === 'countered' && !isBuyer) return res.status(403).json({ success: false, error: 'Only buyer can accept a counter offer' });
        if (action === 'counter' && !counter_price) return res.status(400).json({ success: false, error: 'counter_price is required' });

        const nextStatus = { accept: 'accepted', counter: 'countered', decline: 'declined', withdraw: 'withdrawn' }[action];
        const { rows: [updated] } = await pool.query(
            `UPDATE vehicle_offers
             SET status = $1,
                 counter_price = COALESCE($2, counter_price),
                 responded_at = now()
             WHERE id = $3
             RETURNING *`,
            [nextStatus, action === 'counter' ? counter_price : null, offer.id]
        );

        let checklist = null;
        if (nextStatus === 'accepted') {
            const cRes = await pool.query(
                `INSERT INTO transfer_checklists (offer_id, vehicle_id, buyer_user_id, seller_user_id)
                 VALUES ($1, $2, $3, $4)
                 ON CONFLICT (offer_id) DO UPDATE SET updated_at = now()
                 RETURNING *`,
                [offer.id, offer.vehicle_id, offer.buyer_user_id, offer.seller_user_id]
            );
            checklist = cRes.rows[0];
        }

        const recipient = isSeller ? offer.buyer_user_id : offer.seller_user_id;
        await notify(recipient, `Offer ${nextStatus}`, `${offer.vehicle_title}: offer is now ${nextStatus}.`, '/buyer/deals');

        return res.json({
            success: true,
            offer: {
                ...updated,
                offered_price: Number(updated.offered_price),
                counter_price: updated.counter_price !== null ? Number(updated.counter_price) : null,
            },
            checklist,
        });
    }
);

// Shareable Digital Offer Sheet / Deal Summary PDF (FR-DEAL-06)
offersRouter.get('/:id/summary.pdf', [param('id').isInt({ min: 1 }).toInt()], validate, async (req, res) => {
    const { rows } = await pool.query(
        `SELECT o.*, v.slug AS vehicle_slug, v.title AS vehicle_title, v.asking_price, v.city,
                (SELECT tc.items_json FROM transfer_checklists tc WHERE tc.offer_id = o.id LIMIT 1) AS checklist_items
         FROM vehicle_offers o
         JOIN vehicles_3d v ON v.id = o.vehicle_id
         WHERE o.id = $1 AND (o.buyer_user_id = $2 OR o.seller_user_id = $2)`,
        [req.valid.id, req.user.id]
    );
    if (!rows.length) return res.status(404).json({ success: false, error: 'Offer not found' });
    const row = rows[0];
    const pdfBuf = generateOfferSummaryPdfBuffer({
        offer: row,
        vehicle: { slug: row.vehicle_slug, title: row.vehicle_title, asking_price: row.asking_price, city: row.city },
        checklist: Array.isArray(row.checklist_items) ? row.checklist_items : [],
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="AutoLens-Deal-Summary-${row.id}.pdf"`);
    return res.status(200).send(pdfBuf);
});

// ── 4. Test Drive & Physical Inspection Bookings (/api/bookings) ─────────────
const bookingsRouter = express.Router();
bookingsRouter.use(authMiddleware);

bookingsRouter.get('/mine', async (req, res) => {
    const { rows } = await pool.query(
        `SELECT b.*, v.slug AS vehicle_slug, v.title AS vehicle_title, v.city,
                ub.name AS buyer_name, us.name AS seller_name,
                CASE WHEN b.buyer_user_id = $1 THEN 'buyer' ELSE 'seller' END AS my_role
         FROM test_drive_bookings b
         JOIN vehicles_3d v ON v.id = b.vehicle_id
         JOIN users ub ON ub.id = b.buyer_user_id
         JOIN users us ON us.id = b.seller_user_id
         WHERE b.buyer_user_id = $1 OR b.seller_user_id = $1
         ORDER BY b.created_at DESC`,
        [req.user.id]
    );
    return res.json({ success: true, bookings: rows });
});

bookingsRouter.post(
    '/',
    [
        body('vehicle_id').isInt({ min: 1 }).toInt(),
        body('booking_type').optional().isIn(['test_drive', 'physical_inspection']),
        body('meeting_mode').optional().isIn(['showroom_visit', 'seller_location', 'doorstep']),
        body('preferred_date').isISO8601().withMessage('Valid preferred_date is required'),
        body('preferred_slot').isString().trim().isLength({ min: 3, max: 32 }),
        body('location_note').optional({ values: 'falsy' }).isString().trim().isLength({ max: 240 }),
        body('notes').optional({ values: 'falsy' }).isString().trim().isLength({ max: 400 }),
    ],
    validate,
    async (req, res) => {
        const vRes = await pool.query('SELECT id, title, owner_user_id FROM vehicles_3d WHERE id = $1', [req.valid.vehicle_id]);
        if (!vRes.rows.length) return res.status(404).json({ success: false, error: 'Vehicle not found' });
        const vehicle = vRes.rows[0];

        const { rows: [booking] } = await pool.query(
            `INSERT INTO test_drive_bookings
                (vehicle_id, buyer_user_id, seller_user_id, booking_type, meeting_mode, preferred_date, preferred_slot, location_note, notes)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
             RETURNING *`,
            [
                vehicle.id,
                req.user.id,
                vehicle.owner_user_id,
                req.valid.booking_type || 'test_drive',
                req.valid.meeting_mode || 'showroom_visit',
                req.valid.preferred_date.slice(0, 10),
                req.valid.preferred_slot,
                req.valid.location_note || null,
                req.valid.notes || null,
            ]
        );
        await notify(
            vehicle.owner_user_id,
            `New ${booking.booking_type === 'physical_inspection' ? 'Inspection' : 'Test Drive'} Request`,
            `${vehicle.title} requested for ${booking.preferred_date} (${booking.preferred_slot}).`,
            '/buyer/deals'
        );
        return res.status(201).json({ success: true, booking });
    }
);

bookingsRouter.patch(
    '/:id/status',
    [
        param('id').isInt({ min: 1 }).toInt(),
        body('status').isIn(['confirmed', 'completed', 'cancelled']),
        body('cancellation_reason').optional({ values: 'falsy' }).isString().trim().isLength({ max: 240 }),
    ],
    validate,
    async (req, res) => {
        const { rows } = await pool.query('SELECT * FROM test_drive_bookings WHERE id = $1', [req.valid.id]);
        if (!rows.length) return res.status(404).json({ success: false, error: 'Booking not found' });
        const b = rows[0];
        const isParty = Number(b.buyer_user_id) === Number(req.user.id) || Number(b.seller_user_id) === Number(req.user.id) || req.user.user_type === 'admin';
        if (!isParty) return res.status(403).json({ success: false, error: 'Not authorized' });
        if (['confirmed', 'completed'].includes(req.valid.status) && Number(b.buyer_user_id) === Number(req.user.id) && req.user.user_type !== 'admin') {
            return res.status(403).json({ success: false, error: 'Only seller or admin can confirm or complete bookings' });
        }

        const { rows: [updated] } = await pool.query(
            `UPDATE test_drive_bookings
             SET status = $1, cancellation_reason = COALESCE($2, cancellation_reason)
             WHERE id = $3
             RETURNING *`,
            [req.valid.status, req.valid.cancellation_reason || null, b.id]
        );
        return res.json({ success: true, booking: updated });
    }
);

// ── 5. Pakistan Biometric Transfer Checklist (/api/deals/:offerId/checklist) ─
const checklistRouter = express.Router();
checklistRouter.use(authMiddleware);

checklistRouter.get('/:offerId/checklist', [param('offerId').isInt({ min: 1 }).toInt()], validate, async (req, res) => {
    const { rows } = await pool.query(
        `SELECT * FROM transfer_checklists
         WHERE offer_id = $1 AND (buyer_user_id = $2 OR seller_user_id = $2)`,
        [req.valid.offerId, req.user.id]
    );
    if (!rows.length) return res.status(404).json({ success: false, error: 'Transfer checklist not found' });
    return res.json({ success: true, checklist: rows[0] });
});

checklistRouter.put(
    '/:offerId/checklist',
    [
        param('offerId').isInt({ min: 1 }).toInt(),
        body('items').isArray({ min: 1, max: 12 }),
    ],
    validate,
    async (req, res) => {
        const sanitized = req.valid.items.map((it) => ({
            key: String(it.key || '').slice(0, 40),
            label: String(it.label || '').slice(0, 160),
            done: Boolean(it.done),
        }));
        const { rows } = await pool.query(
            `UPDATE transfer_checklists
             SET items_json = $1::jsonb
             WHERE offer_id = $2 AND (buyer_user_id = $3 OR seller_user_id = $3)
             RETURNING *`,
            [JSON.stringify(sanitized), req.valid.offerId, req.user.id]
        );
        if (!rows.length) return res.status(404).json({ success: false, error: 'Transfer checklist not found' });
        return res.json({ success: true, checklist: rows[0] });
    }
);

// ── 6. Car Finance & TCO Calculator (/api/finance) ───────────────────────────
const financeRouter = express.Router();

financeRouter.get('/presets', async (_req, res) => {
    const { rows } = await pool.query(
        'SELECT id, bank_label, financing_type, annual_rate_pct, min_down_pct, max_tenure_yrs FROM finance_rate_presets WHERE is_active = true ORDER BY id ASC'
    ).catch(() => ({ rows: [] }));
    return res.json({
        success: true,
        presets: rows.map((r) => ({ ...r, annual_rate_pct: Number(r.annual_rate_pct) })),
    });
});

financeRouter.post(
    '/calculate',
    [
        body('vehicle_price').isFloat({ min: 100000 }).toFloat(),
        body('down_payment_pct').optional().isFloat({ min: 10, max: 70 }).toFloat(),
        body('tenure_years').optional().isInt({ min: 1, max: 7 }).toInt(),
        body('annual_rate_pct').optional().isFloat({ min: 0, max: 60 }).toFloat(),
        body('financing_type').optional().isIn(['conventional', 'islamic_ijarah', 'islamic_murabaha']),
        body('annual_insurance_pct').optional().isFloat({ min: 0, max: 10 }).toFloat(),
        body('tracker_fee_monthly').optional().isFloat({ min: 0, max: 50000 }).toFloat(),
    ],
    validate,
    (req, res) => {
        const result = calculateCarFinance({
            vehiclePrice: req.valid.vehicle_price,
            downPaymentPct: req.valid.down_payment_pct,
            tenureYears: req.valid.tenure_years,
            annualRatePct: req.valid.annual_rate_pct,
            financingType: req.valid.financing_type,
            annualInsurancePct: req.valid.annual_insurance_pct,
            trackerFeeMonthly: req.valid.tracker_fee_monthly,
        });
        return res.json({ success: true, estimate: result });
    }
);

financeRouter.post(
    '/tco',
    [
        body('vehicle_price').isFloat({ min: 100000 }).toFloat(),
        body('fuel_type').optional().isString(),
        body('monthly_km').optional().isFloat({ min: 0, max: 20000 }).toFloat(),
        body('fuel_price_per_litre').optional().isFloat({ min: 0, max: 2000 }).toFloat(),
        body('annual_token_tax').optional().isFloat({ min: 0, max: 500000 }).toFloat(),
    ],
    validate,
    (req, res) => {
        return res.json({
            success: true,
            tco: calculateMonthlyTco({
                vehiclePrice: req.valid.vehicle_price,
                fuelType: req.valid.fuel_type,
                monthlyKm: req.valid.monthly_km,
                fuelPricePerLitre: req.valid.fuel_price_per_litre,
                annualTokenTax: req.valid.annual_token_tax,
            }),
        });
    }
);

module.exports = {
    savedVehiclesRouter,
    chatRouter,
    offersRouter,
    bookingsRouter,
    checklistRouter,
    financeRouter,
};
