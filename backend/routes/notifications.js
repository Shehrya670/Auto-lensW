/**
 * Notifications — /api/notifications  (any signed-in user, own rows only)
 */
const express = require('express');
const { param } = require('express-validator');
const pool = require('../db');
const { authMiddleware } = require('../middleware/auth');
const { validate } = require('../middleware/validate');

const router = express.Router();
router.use(authMiddleware);

router.get('/', async (req, res) => {
    const [list, unread] = await Promise.all([
        pool.query('SELECT id, title, message, link, read_at, created_at FROM notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 30', [req.user.id]),
        pool.query('SELECT COUNT(*)::int AS n FROM notifications WHERE user_id = $1 AND read_at IS NULL', [req.user.id]),
    ]);
    res.json({ success: true, notifications: list.rows, unread: unread.rows[0].n });
});

router.post('/read-all', async (req, res) => {
    await pool.query('UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL', [req.user.id]);
    res.json({ success: true });
});

router.post('/:id/read', [param('id').isInt({ min: 1 }).toInt()], validate, async (req, res) => {
    const { rows } = await pool.query(
        'UPDATE notifications SET read_at = COALESCE(read_at, now()) WHERE id = $1 AND user_id = $2 RETURNING id',
        [req.valid.id, req.user.id]);
    if (!rows.length) return res.status(404).json({ success: false, error: 'Notification not found' });
    return res.json({ success: true });
});

module.exports = router;
