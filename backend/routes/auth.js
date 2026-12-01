const express = require('express');
const router = express.Router();
const { body, validationResult } = require('express-validator');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const pool = require('../db');
const { uploadAvatar, cloudinary, getPublicIdFromUrl } = require('../cloudinary');

const { authMiddleware } = require('../middleware/auth');

const getJwtConfig = () => {
    if (!process.env.JWT_SECRET) {
        return { ok: false, message: 'JWT_SECRET is not configured' };
    }
    return { ok: true, secret: process.env.JWT_SECRET, expiresIn: process.env.JWT_EXPIRE || '7d' };
};


/** pg returns NUMERIC as a string; expose budget_max as a number. */
const serializeUser = (u) => (u ? { ...u, budget_max: u.budget_max === null || u.budget_max === undefined ? u.budget_max : Number(u.budget_max) } : u);

// @route   POST api/auth/signup
// @desc    Register a user
// @access  Public
router.post('/signup', [
    // Validation rules
    body('name').notEmpty().withMessage('Name is required').trim(),
    body('email').isEmail().withMessage('Please include a valid email').normalizeEmail(),
    body('password')
        .isLength({ min: 6 })
        .withMessage('Password must be at least 6 characters long')
        .matches(/^(?=.*[A-Za-z])(?=.*\d)/)
        .withMessage('Password must contain at least one letter and one number'),
    // Accept any locale for phone numbers to support international formats
    body('phone').optional().isMobilePhone('any').withMessage('Please enter a valid phone number'),
    body('user_type').isIn(['buyer', 'seller', 'dealer']).withMessage('Invalid user type')
], async (req, res) => {
    // Check for validation errors
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
        return res.status(400).json({
            success: false,
            errors: errors.array()
        });
    }

    const { name, email, password, phone, user_type } = req.body;

    try {
        // Check if user already exists
        const userExists = await pool.query(
            'SELECT * FROM users WHERE email = $1',
            [email]
        );

        if (userExists.rows.length > 0) {
            return res.status(400).json({
                success: false,
                message: 'User already exists with this email'
            });
        }

        // Hash password
        const salt = await bcrypt.genSalt(10);
        const hashedPassword = await bcrypt.hash(password, salt);

        // Insert user into database
        const newUser = await pool.query(
            `INSERT INTO users (name, email, password, phone, user_type) 
             VALUES ($1, $2, $3, $4, $5) 
             RETURNING id, name, email, phone, user_type, created_at`,
            [name, email, hashedPassword, phone || null, user_type || 'buyer']
        );

        const user = newUser.rows[0];

        // Create JWT payload
        const payload = {
            user: {
                id: user.id,
                name: user.name,
                email: user.email,
                user_type: user.user_type
            }
        };

        const jwtConfig = getJwtConfig();
        if (!jwtConfig.ok) {
            return res.status(500).json({ success: false, message: jwtConfig.message });
        }

        // Sign token
        jwt.sign(
            payload,
            jwtConfig.secret,
            { expiresIn: jwtConfig.expiresIn },
            (err, token) => {
                if (err) throw err;
                res.status(201).json({
                    success: true,
                    token,
                    user: {
                        id: user.id,
                        name: user.name,
                        email: user.email,
                        phone: user.phone,
                        user_type: user.user_type
                    }
                });
            }
        );
    } catch (err) {
        console.error(err.message);
        res.status(500).json({
            success: false,
            message: 'Server error'
        });
    }
});

// @route   POST api/auth/login
// @desc    Authenticate user & get token
// @access  Public
router.post('/login', [
    body('email').isEmail().withMessage('Please include a valid email').normalizeEmail(),
    body('password').exists().withMessage('Password is required')
], async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
        return res.status(400).json({
            success: false,
            errors: errors.array()
        });
    }

    const { email, password } = req.body;

    try {
        // Check if user exists
        const userResult = await pool.query(
            'SELECT * FROM users WHERE email = $1',
            [email]
        );

        if (userResult.rows.length === 0) {
            return res.status(400).json({
                success: false,
                message: 'Invalid credentials'
            });
        }

        const user = userResult.rows[0];

        // Check if user is active
        if (!user.is_active) {
            return res.status(403).json({
                success: false,
                message: 'Your account has been deactivated. Please contact support.'
            });
        }

        // Verify password
        const isMatch = await bcrypt.compare(password, user.password);
        if (!isMatch) {
            return res.status(400).json({
                success: false,
                message: 'Invalid credentials'
            });
        }

        // Update last login
        await pool.query(
            'UPDATE users SET last_login = CURRENT_TIMESTAMP WHERE id = $1',
            [user.id]
        );

        // Create JWT payload
        const payload = {
            user: {
                id: user.id,
                name: user.name,
                email: user.email,
                user_type: user.user_type
            }
        };

        const jwtConfig = getJwtConfig();
        if (!jwtConfig.ok) {
            return res.status(500).json({ success: false, message: jwtConfig.message });
        }

        // Sign token
        jwt.sign(
            payload,
            jwtConfig.secret,
            { expiresIn: jwtConfig.expiresIn },
            (err, token) => {
                if (err) throw err;
                res.json({
                    success: true,
                    token,
                    user: {
                        id: user.id,
                        name: user.name,
                        email: user.email,
                        phone: user.phone,
                        user_type: user.user_type,
                        avatar_url: user.avatar_url,
                        location: user.location
                    }
                });
            }
        );
    } catch (err) {
        console.error(err.message);
        res.status(500).json({
            success: false,
            message: 'Server error'
        });
    }
});

// @route   GET api/auth/me
// @desc    Get current user
// @access  Private
router.get('/me', authMiddleware, async (req, res) => {
    try {
        const userResult = await pool.query(
            'SELECT id, name, email, phone, user_type, avatar_url, location, bio, city, budget_max, preferred_brands, created_at FROM users WHERE id = $1',
            [req.user.id]
        );

        if (userResult.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'User not found'
            });
        }

        res.json({
            success: true,
            user: serializeUser(userResult.rows[0])
        });
    } catch (err) {
        console.error(err.message);
        res.status(500).json({
            success: false,
            message: 'Server error'
        });
    }
});

// @route   PUT api/auth/me
// @desc    Update current user's profile
// @access  Private
router.put(
    '/me',
    authMiddleware,
    [
        body('name').optional().trim().isLength({ min: 2 }).withMessage('Name must be at least 2 characters'),
        body('phone').optional().isMobilePhone('any').withMessage('Please enter a valid phone number'),
        body('avatar_url').optional().trim(),
        body('location').optional().trim().isLength({ max: 100 }).withMessage('Location is too long'),
        body('bio').optional().trim().isLength({ max: 500 }).withMessage('Bio is too long'),
        body('city').optional({ values: 'null' }).trim().isLength({ max: 60 }).withMessage('City is too long')
            .matches(/^[\p{L} .'-]*$/u).withMessage('City contains invalid characters'),
        body('budget_max').optional({ values: 'null' }).isInt({ min: 0, max: 1e11 }).withMessage('Budget must be a whole number of rupees').toInt(),
        body('preferred_brands').optional().isArray({ max: 10 }).withMessage('Choose up to 10 brands'),
        body('preferred_brands.*').isString().matches(/^[a-z0-9-]{1,80}$/).withMessage('Invalid brand'),
    ],
    async (req, res) => {
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
            return res.status(400).json({
                success: false,
                errors: errors.array(),
            });
        }

        const { name, phone, avatar_url, location, bio, city, budget_max, preferred_brands } = req.body;

        try {
            const updateFields = [];
            const values = [];
            let i = 1;

            if (name !== undefined) {
                updateFields.push(`name = $${i++}`);
                values.push(name);
            }
            if (phone !== undefined) {
                updateFields.push(`phone = $${i++}`);
                values.push(phone || null);
            }
            if (avatar_url !== undefined) {
                updateFields.push(`avatar_url = $${i++}`);
                values.push(avatar_url || null);
            }
            if (location !== undefined) {
                updateFields.push(`location = $${i++}`);
                values.push(location || null);
            }
            if (bio !== undefined) {
                updateFields.push(`bio = $${i++}`);
                values.push(bio || null);
            }

            if (city !== undefined) {
                updateFields.push(`city = $${i++}`);
                values.push(city || null);
            }
            if (budget_max !== undefined) {
                updateFields.push(`budget_max = $${i++}`);
                values.push(budget_max === null || budget_max === '' ? null : budget_max);
            }
            if (preferred_brands !== undefined) {
                const unique = [...new Set(preferred_brands)];
                if (unique.length) {
                    const known = await pool.query('SELECT slug FROM car_brands WHERE slug = ANY($1)', [unique]);
                    if (known.rows.length !== unique.length) {
                        return res.status(400).json({ success: false, message: 'One or more selected brands are not in the catalogue' });
                    }
                }
                updateFields.push(`preferred_brands = $${i++}`);
                values.push(unique);
            }

            if (updateFields.length === 0) {
                return res.status(400).json({
                    success: false,
                    message: 'No fields to update',
                });
            }

            values.push(req.user.id);
            const query = `UPDATE users SET ${updateFields.join(', ')} WHERE id = $${i} RETURNING id, name, email, phone, user_type, avatar_url, location, bio, city, budget_max, preferred_brands, created_at`;
            const result = await pool.query(query, values);

            res.json({
                success: true,
                user: serializeUser(result.rows[0]),
            });
        } catch (err) {
            console.error(err.message);
            res.status(500).json({
                success: false,
                message: 'Server error',
            });
        }
    }
);

// @route   POST api/auth/avatar
// @desc    Upload profile avatar image
// @access  Private
router.post('/avatar', authMiddleware, (req, res) => {
    uploadAvatar.single('avatar')(req, res, async (err) => {
        if (err) {
            return res.status(400).json({ success: false, message: err.message || 'Upload failed' });
        }
        if (!req.file) {
            return res.status(400).json({ success: false, message: 'No file uploaded' });
        }
        try {
            const avatarUrl = req.file.path; // Cloudinary URL

            // Delete old avatar from Cloudinary if it exists
            const oldUser = await pool.query('SELECT avatar_url FROM users WHERE id = $1', [req.user.id]);
            const oldPublicId = getPublicIdFromUrl(oldUser.rows[0]?.avatar_url);
            if (oldPublicId) {
                await cloudinary.uploader.destroy(oldPublicId).catch(() => {});
            }

            const result = await pool.query(
                'UPDATE users SET avatar_url = $1 WHERE id = $2 RETURNING id, name, email, phone, user_type, avatar_url, location, bio, city, budget_max, preferred_brands, created_at',
                [avatarUrl, req.user.id]
            );
            res.json({ success: true, user: serializeUser(result.rows[0]) });
        } catch (e) {
            console.error(e.message);
            res.status(500).json({ success: false, message: 'Server error' });
        }
    });
});

// @route   POST api/auth/logout
// @desc    Logout user (client-side; no server state)
// @access  Public
router.post('/logout', (req, res) => {
    res.json({
        success: true,
        message: 'Logged out successfully'
    });
});

module.exports = router;