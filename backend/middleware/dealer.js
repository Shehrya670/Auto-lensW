const pool = require('../db');

/**
 * Loads the signed-in user's dealership into req.dealer.
 * Every /api/dealer/* query is then scoped with req.dealer.id, so a dealer can
 * only ever read or change its own inventory, offers and leads.
 */
async function loadDealer(req, res, next) {
    const { rows } = await pool.query(
        `SELECT id, owner_user_id, business_name, slug, owner_name, description, phone, email, address,
                city, dealership_type, registration_number, verification_status, verification_notes,
                verified_at, is_demo, created_at, updated_at
         FROM dealers WHERE owner_user_id = $1`, [req.user.id]);
    if (!rows.length) {
        return res.status(409).json({ success: false, code: 'ONBOARDING_REQUIRED', error: 'Complete your dealership profile first' });
    }
    req.dealer = rows[0];
    return next();
}

/** Blocks write actions for suspended dealerships. */
function requireActiveDealer(req, res, next) {
    if (req.dealer.verification_status === 'suspended') {
        return res.status(403).json({ success: false, code: 'DEALER_SUSPENDED', error: 'Your dealership is suspended. Contact DriveDeal support.' });
    }
    return next();
}

async function audit(actorUserId, action, entityType, entityId, metadata = {}) {
    try {
        await pool.query(
            'INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, metadata) VALUES ($1, $2, $3, $4, $5)',
            [actorUserId, action, entityType, entityId, JSON.stringify(metadata)]);
    } catch (err) {
        console.error('audit log failed:', err.message);
    }
}

async function notify(userId, title, message, link) {
    try {
        await pool.query('INSERT INTO notifications (user_id, title, message, link) VALUES ($1, $2, $3, $4)', [userId, title, message, link]);
    } catch (err) {
        console.error('notification failed:', err.message);
    }
}

module.exports = { loadDealer, requireActiveDealer, audit, notify };
