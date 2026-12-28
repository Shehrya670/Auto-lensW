const crypto = require('crypto');
const express = require('express');
const router = express.Router();
const rateLimit = require('express-rate-limit');
const { body, validationResult } = require('express-validator');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const pool = require('../db');
const { uploadAvatar, cloudinary, getPublicIdFromUrl } = require('../cloudinary');
const { authMiddleware } = require('../middleware/auth');
const { audit } = require('../middleware/dealer');
const emailService = require('../services/emailService');

// Valid bcrypt hash used for constant-time comparison when an email does not exist.
const DUMMY_PASSWORD_HASH = '$2a$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy';
const RESET_TOKEN_RE = /^[a-f0-9]{64}$/i;
const GENERIC_FORGOT_MESSAGE = 'If an account exists for that email, we have sent password reset instructions.';

const getJwtConfig = () => {
    if (!process.env.JWT_SECRET) {
        return { ok: false, message: 'JWT_SECRET is not configured' };
    }
    return { ok: true, secret: process.env.JWT_SECRET, expiresIn: process.env.JWT_EXPIRE || '7d' };
};

const getResetExpiryMinutes = () => {
    const parsed = parseInt(process.env.PASSWORD_RESET_EXPIRE_MINUTES || '30', 10);
    if (!Number.isFinite(parsed)) return 30;
    return Math.max(5, Math.min(120, parsed));
};

const hashResetToken = (rawToken) =>
    crypto.createHash('sha256').update(String(rawToken).trim().toLowerCase()).digest('hex');

const signUserToken = (user, jwtConfig) =>
    jwt.sign(
        {
            user: {
                id: user.id,
                name: user.name,
                email: user.email,
                user_type: user.user_type,
                tv: Number(user.token_version ?? 0),
            },
        },
        jwtConfig.secret,
        { expiresIn: jwtConfig.expiresIn }
    );

/** pg returns NUMERIC as a string; expose budget_max as a number. */
const serializeUser = (u) =>
    u
        ? {
              ...u,
              budget_max:
                  u.budget_max === null || u.budget_max === undefined
                      ? u.budget_max
                      : Number(u.budget_max),
          }
        : u;

const normalizePhone = (value) => String(value).replace(/[\s().-]/g, '');

const isValidPhone = (value) => {
    const compact = normalizePhone(value);
    return /^\+?\d{10,15}$/.test(compact);
};

const emailValidator = () =>
    body('email')
        .exists({ checkNull: true })
        .withMessage('Email is required')
        .bail()
        .isString()
        .withMessage('Please include a valid email')
        .bail()
        .trim()
        .notEmpty()
        .withMessage('Email is required')
        .bail()
        .isLength({ max: 100 })
        .withMessage('Email is too long')
        .bail()
        .isEmail()
        .withMessage('Please include a valid email')
        .toLowerCase();

const passwordValidator = (field = 'password') =>
    body(field)
        .exists({ checkNull: true })
        .withMessage('Password is required')
        .bail()
        .isString()
        .withMessage('Password must be text')
        .bail()
        .notEmpty()
        .withMessage('Password is required')
        .bail()
        .isLength({ min: 6, max: 128 })
        .withMessage('Password must be between 6 and 128 characters long')
        .bail()
        .matches(/^(?=.*[A-Za-z])(?=.*\d)/)
        .withMessage('Password must contain at least one letter and one number');

const phoneValidator = (field = 'phone') =>
    body(field)
        .optional({ values: 'falsy' })
        .isString()
        .withMessage('Please enter a valid phone number')
        .bail()
        .trim()
        .isLength({ max: 20 })
        .withMessage('Phone number is too long')
        .bail()
        .custom((v) => {
            if (!isValidPhone(v)) throw new Error('Please enter a valid phone number');
            return true;
        });

const sendValidationErrors = (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
        const list = errors.array();
        res.status(400).json({
            success: false,
            message: list[0].msg,
            errors: list,
        });
        return true;
    }
    return false;
};

/** Runs callback inside a SQL transaction when pool.connect is available. */
async function withTransaction(fn) {
    if (typeof pool.connect === 'function') {
        const client = await pool.connect();
        try {
            await client.query('BEGIN');
            const result = await fn(client);
            await client.query('COMMIT');
            return result;
        } catch (err) {
            await client.query('ROLLBACK').catch(() => {});
            throw err;
        } finally {
            client.release();
        }
    }
    return fn(pool);
}

const forgotPasswordLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: process.env.NODE_ENV === 'test' ? 1000 : 10,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        success: false,
        message: 'Too many password reset requests. Please try again in 15 minutes.',
    },
});

const resetPasswordLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: process.env.NODE_ENV === 'test' ? 1000 : 15,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        success: false,
        message: 'Too many password reset attempts. Please try again later.',
    },
});

// @route   POST api/auth/signup
// @desc    Register a user
// @access  Public
router.post(
    '/signup',
    [
        body('name')
            .exists({ checkNull: true })
            .withMessage('Name is required')
            .isString()
            .withMessage('Name must be text')
            .trim()
            .isLength({ min: 2, max: 100 })
            .withMessage('Name must be between 2 and 100 characters'),
        emailValidator(),
        passwordValidator('password'),
        phoneValidator(),
        body('user_type')
            .optional({ values: 'falsy' })
            .isIn(['buyer', 'seller', 'dealer'])
            .withMessage('Invalid user type'),
    ],
    async (req, res) => {
        if (sendValidationErrors(req, res)) return undefined;

        const jwtConfig = getJwtConfig();
        if (!jwtConfig.ok) {
            return res.status(500).json({ success: false, message: jwtConfig.message });
        }

        const { name, email, password, phone, user_type } = req.body;
        const cleanPhone = phone && phone.trim() ? phone.trim() : null;
        const role = user_type || 'buyer';

        try {
            const userExists = await pool.query(
                'SELECT id FROM users WHERE LOWER(email) = LOWER($1)',
                [email]
            );

            if (userExists.rows.length > 0) {
                return res.status(409).json({
                    success: false,
                    message: 'An account with this email already exists',
                });
            }

            const salt = await bcrypt.genSalt(10);
            const hashedPassword = await bcrypt.hash(password, salt);

            const newUser = await pool.query(
                `INSERT INTO users (name, email, password, phone, user_type)
                 VALUES ($1, $2, $3, $4, $5)
                 RETURNING id, name, email, phone, user_type, token_version, created_at`,
                [name, email, hashedPassword, cleanPhone, role]
            );

            const user = newUser.rows[0];
            const token = signUserToken(user, jwtConfig);

            return res.status(201).json({
                success: true,
                token,
                user: {
                    id: user.id,
                    name: user.name,
                    email: user.email,
                    phone: user.phone,
                    user_type: user.user_type,
                },
            });
        } catch (err) {
            if (err && err.code === '23505') {
                return res.status(409).json({
                    success: false,
                    message: 'An account with this email already exists',
                });
            }
            console.error(err.message);
            return res.status(500).json({
                success: false,
                message: 'Server error',
            });
        }
    }
);

// @route   POST api/auth/login
// @desc    Authenticate user & get token
// @access  Public
router.post(
    '/login',
    [
        emailValidator(),
        body('password')
            .exists({ checkNull: true })
            .withMessage('Password is required')
            .isString()
            .withMessage('Password is required')
            .notEmpty()
            .withMessage('Password is required')
            .isLength({ max: 128 })
            .withMessage('Invalid email or password'),
    ],
    async (req, res) => {
        if (sendValidationErrors(req, res)) return undefined;

        const jwtConfig = getJwtConfig();
        if (!jwtConfig.ok) {
            return res.status(500).json({ success: false, message: jwtConfig.message });
        }

        const { email, password } = req.body;

        try {
            const userResult = await pool.query(
                'SELECT * FROM users WHERE LOWER(email) = LOWER($1)',
                [email]
            );

            const user = userResult.rows[0] || null;
            const hashToCheck = user ? user.password : DUMMY_PASSWORD_HASH;
            const isMatch = await bcrypt.compare(password, hashToCheck);

            if (!user || !isMatch) {
                return res.status(401).json({
                    success: false,
                    message: 'Invalid email or password',
                });
            }

            if (!user.is_active) {
                return res.status(403).json({
                    success: false,
                    message: 'Your account has been deactivated. Please contact support.',
                });
            }

            if (user.user_type === 'admin') {
                return res.status(403).json({
                    success: false,
                    code: 'USE_ADMIN_PORTAL',
                    message: 'Administrator accounts must sign in through the dedicated Admin Portal at /admin/login.',
                });
            }

            await pool.query(
                'UPDATE users SET last_login = CURRENT_TIMESTAMP WHERE id = $1',
                [user.id]
            );

            const token = signUserToken(user, jwtConfig);

            return res.json({
                success: true,
                token,
                user: {
                    id: user.id,
                    name: user.name,
                    email: user.email,
                    phone: user.phone,
                    user_type: user.user_type,
                    avatar_url: user.avatar_url,
                    location: user.location,
                },
            });
        } catch (err) {
            console.error(err.message);
            return res.status(500).json({
                success: false,
                message: 'Server error',
            });
        }
    }
);

// @route   POST api/auth/admin/login
// @desc    Dedicated Platform Administrator authentication (separate from consumer /login)
// @access  Public (Admin accounts only)
router.post(
    '/admin/login',
    [
        emailValidator(),
        body('password')
            .exists({ checkNull: true })
            .withMessage('Password is required')
            .isString()
            .withMessage('Password is required')
            .notEmpty()
            .withMessage('Password is required')
            .isLength({ max: 128 })
            .withMessage('Invalid administrator credentials'),
    ],
    async (req, res) => {
        if (sendValidationErrors(req, res)) return undefined;

        const jwtConfig = getJwtConfig();
        if (!jwtConfig.ok) {
            return res.status(500).json({ success: false, message: jwtConfig.message });
        }

        const { email, password } = req.body;

        try {
            const userResult = await pool.query(
                'SELECT * FROM users WHERE LOWER(email) = LOWER($1)',
                [email]
            );

            const user = userResult.rows[0] || null;
            const hashToCheck = user ? user.password : DUMMY_PASSWORD_HASH;
            const isMatch = await bcrypt.compare(password, hashToCheck);

            if (!user || !isMatch) {
                return res.status(401).json({
                    success: false,
                    message: 'Invalid administrator email or password',
                });
            }

            if (user.user_type !== 'admin') {
                return res.status(403).json({
                    success: false,
                    code: 'ADMIN_PORTAL_ONLY',
                    message: 'This portal is restricted to AutoLens Platform Administrators. Please sign in at /login.',
                });
            }

            if (!user.is_active) {
                return res.status(403).json({
                    success: false,
                    message: 'This administrator account has been deactivated.',
                });
            }

            await pool.query(
                'UPDATE users SET last_login = CURRENT_TIMESTAMP WHERE id = $1',
                [user.id]
            );

            await pool.query(
                `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, meta)
                 VALUES ($1, 'admin.login', 'user', $1, $2::jsonb)`,
                [user.id, JSON.stringify({ email: user.email })]
            ).catch(() => {});

            const token = signUserToken(user, jwtConfig);

            return res.json({
                success: true,
                token,
                user: {
                    id: user.id,
                    name: user.name,
                    email: user.email,
                    phone: user.phone,
                    user_type: user.user_type,
                    avatar_url: user.avatar_url,
                    location: user.location,
                },
            });
        } catch (err) {
            console.error(err.message);
            return res.status(500).json({
                success: false,
                message: 'Server error',
            });
        }
    }
);

// @route   POST api/auth/forgot-password
// @desc    Request a single-use, expiring password reset link
// @access  Public
router.post('/forgot-password', forgotPasswordLimiter, [emailValidator()], async (req, res) => {
    if (sendValidationErrors(req, res)) return undefined;

    const { email } = req.body;

    try {
        const { rows } = await pool.query(
            'SELECT id, name, email, is_active FROM users WHERE LOWER(email) = LOWER($1)',
            [email]
        );

        const user = rows[0];
        if (!user || !user.is_active) {
            // Identical response regardless of whether the email exists or is deactivated.
            return res.json({
                success: true,
                message: GENERIC_FORGOT_MESSAGE,
            });
        }

        const rawToken = crypto.randomBytes(32).toString('hex');
        const tokenHash = hashResetToken(rawToken);
        const expiresMinutes = getResetExpiryMinutes();
        const ip = (req.ip || '').slice(0, 45) || null;

        await withTransaction(async (client) => {
            await client.query(
                'UPDATE password_reset_tokens SET used_at = now() WHERE user_id = $1 AND used_at IS NULL',
                [user.id]
            );
            await client.query(
                `INSERT INTO password_reset_tokens (user_id, token_hash, expires_at, created_ip)
                 VALUES ($1, $2, now() + ($3 * interval '1 minute'), $4)`,
                [user.id, tokenHash, expiresMinutes, ip]
            );
        });

        const delivery = await emailService.sendPasswordResetEmail({
            to: user.email,
            name: user.name,
            token: rawToken,
            expiresMinutes,
        });

        await audit(user.id, 'auth.password_reset_requested', 'user', user.id, {
            provider: delivery.provider,
        });

        const payload = {
            success: true,
            message: GENERIC_FORGOT_MESSAGE,
        };

        // Only expose a clickable preview link in local development without external SMTP.
        if (
            process.env.NODE_ENV === 'development' &&
            delivery.provider === 'console' &&
            process.env.EXPOSE_DEV_RESET_LINK !== 'false'
        ) {
            payload.dev_reset_url = delivery.resetUrl;
        }

        return res.json(payload);
    } catch (err) {
        console.error('forgot-password error:', err.message);
        return res.status(500).json({
            success: false,
            message: 'Unable to process password reset right now. Please try again later.',
        });
    }
});

// @route   POST api/auth/reset-password/validate
// @desc    Pre-check whether a password reset token is valid (without consuming it)
// @access  Public
router.post('/reset-password/validate', resetPasswordLimiter, async (req, res) => {
    const rawToken = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
    if (!RESET_TOKEN_RE.test(rawToken)) {
        return res.status(400).json({
            success: false,
            valid: false,
            reason: 'invalid',
            message: 'This password reset link is invalid.',
        });
    }

    try {
        const tokenHash = hashResetToken(rawToken);
        const { rows } = await pool.query(
            `SELECT t.id, t.expires_at, t.used_at, u.is_active
             FROM password_reset_tokens t
             JOIN users u ON u.id = t.user_id
             WHERE t.token_hash = $1`,
            [tokenHash]
        );

        if (!rows.length) {
            return res.status(400).json({
                success: false,
                valid: false,
                reason: 'invalid',
                message: 'This password reset link is invalid.',
            });
        }

        const record = rows[0];
        if (record.used_at) {
            return res.status(400).json({
                success: false,
                valid: false,
                reason: 'used',
                message: 'This password reset link has already been used. Please request a new one.',
            });
        }

        if (new Date(record.expires_at) <= new Date()) {
            return res.status(400).json({
                success: false,
                valid: false,
                reason: 'expired',
                message: 'This password reset link has expired. Please request a new one.',
            });
        }

        if (!record.is_active) {
            return res.status(403).json({
                success: false,
                valid: false,
                reason: 'inactive',
                message: 'Your account has been deactivated. Please contact support.',
            });
        }

        return res.json({ success: true, valid: true });
    } catch (err) {
        console.error('reset-password/validate error:', err.message);
        return res.status(500).json({
            success: false,
            valid: false,
            message: 'Unable to validate reset link right now.',
        });
    }
});

// @route   POST api/auth/reset-password
// @desc    Consume a valid reset token, update password, and revoke existing JWT sessions
// @access  Public
router.post(
    '/reset-password',
    resetPasswordLimiter,
    [
        body('token')
            .exists({ checkNull: true })
            .withMessage('Reset token is required')
            .isString()
            .withMessage('Reset token is invalid')
            .trim()
            .matches(RESET_TOKEN_RE)
            .withMessage('This password reset link is invalid.'),
        passwordValidator('password'),
    ],
    async (req, res) => {
        if (sendValidationErrors(req, res)) return undefined;

        const { token: rawToken, password } = req.body;
        const tokenHash = hashResetToken(rawToken);

        try {
            const outcome = await withTransaction(async (client) => {
                const { rows } = await client.query(
                    `SELECT t.id, t.user_id, t.expires_at, t.used_at,
                            u.password AS current_password, u.is_active
                     FROM password_reset_tokens t
                     JOIN users u ON u.id = t.user_id
                     WHERE t.token_hash = $1
                     FOR UPDATE`,
                    [tokenHash]
                );

                if (!rows.length) {
                    return {
                        status: 400,
                        body: {
                            success: false,
                            reason: 'invalid',
                            message: 'This password reset link is invalid.',
                        },
                    };
                }

                const record = rows[0];
                if (record.used_at) {
                    return {
                        status: 400,
                        body: {
                            success: false,
                            reason: 'used',
                            message: 'This password reset link has already been used. Please request a new one.',
                        },
                    };
                }

                if (new Date(record.expires_at) <= new Date()) {
                    return {
                        status: 400,
                        body: {
                            success: false,
                            reason: 'expired',
                            message: 'This password reset link has expired. Please request a new one.',
                        },
                    };
                }

                if (!record.is_active) {
                    return {
                        status: 403,
                        body: {
                            success: false,
                            reason: 'inactive',
                            message: 'Your account has been deactivated. Please contact support.',
                        },
                    };
                }

                // Prevent reusing the existing password without burning the reset link.
                const isSamePassword = await bcrypt.compare(password, record.current_password);
                if (isSamePassword) {
                    return {
                        status: 400,
                        body: {
                            success: false,
                            reason: 'same_password',
                            message: 'New password must be different from your current password.',
                        },
                    };
                }

                // Atomically consume the token to prevent concurrent replay attacks.
                const consumed = await client.query(
                    `UPDATE password_reset_tokens
                     SET used_at = now()
                     WHERE id = $1 AND used_at IS NULL AND expires_at > now()
                     RETURNING id`,
                    [record.id]
                );

                if (!consumed.rows.length) {
                    return {
                        status: 400,
                        body: {
                            success: false,
                            reason: 'used',
                            message: 'This password reset link has already been used. Please request a new one.',
                        },
                    };
                }

                const salt = await bcrypt.genSalt(10);
                const hashedPassword = await bcrypt.hash(password, salt);

                await client.query(
                    `UPDATE users
                     SET password = $1,
                         token_version = COALESCE(token_version, 0) + 1,
                         password_changed_at = now()
                     WHERE id = $2`,
                    [hashedPassword, record.user_id]
                );

                await client.query(
                    'UPDATE password_reset_tokens SET used_at = now() WHERE user_id = $1 AND used_at IS NULL',
                    [record.user_id]
                );

                return {
                    status: 200,
                    userId: record.user_id,
                    body: {
                        success: true,
                        message: 'Password updated successfully. You can now sign in with your new password.',
                    },
                };
            });

            if (outcome.status === 200 && outcome.userId) {
                await audit(outcome.userId, 'auth.password_reset_completed', 'user', outcome.userId);
            }

            return res.status(outcome.status).json(outcome.body);
        } catch (err) {
            console.error('reset-password error:', err.message);
            return res.status(500).json({
                success: false,
                message: 'Unable to reset password right now. Please try again later.',
            });
        }
    }
);

// @route   GET api/auth/me
// @desc    Get current user
// @access  Private
router.get('/me', authMiddleware, async (req, res) => {
    try {
        const userResult = await pool.query(
            'SELECT id, name, email, phone, whatsapp_number, user_type, avatar_url, location, bio, city, budget_max, preferred_brands, created_at FROM users WHERE id = $1',
            [req.user.id]
        );

        if (userResult.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'User not found',
            });
        }

        return res.json({
            success: true,
            user: serializeUser(userResult.rows[0]),
        });
    } catch (err) {
        console.error(err.message);
        return res.status(500).json({
            success: false,
            message: 'Server error',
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
        body('name').optional().isString().trim().isLength({ min: 2, max: 100 }).withMessage('Name must be between 2 and 100 characters'),
        phoneValidator('phone'),
        phoneValidator('whatsapp_number'),
        body('avatar_url').optional({ values: 'falsy' }).isString().trim(),
        body('location').optional({ values: 'falsy' }).isString().trim().isLength({ max: 100 }).withMessage('Location is too long'),
        body('bio').optional({ values: 'falsy' }).isString().trim().isLength({ max: 500 }).withMessage('Bio is too long'),
        body('city')
            .optional({ values: 'null' })
            .isString()
            .trim()
            .isLength({ max: 60 })
            .withMessage('City is too long')
            .matches(/^[\p{L} .'-]*$/u)
            .withMessage('City contains invalid characters'),
        body('budget_max')
            .optional({ values: 'null' })
            .isInt({ min: 0, max: 1e11 })
            .withMessage('Budget must be a whole number of rupees')
            .toInt(),
        body('preferred_brands').optional().isArray({ max: 10 }).withMessage('Choose up to 10 brands'),
        body('preferred_brands.*').isString().matches(/^[a-z0-9-]{1,80}$/).withMessage('Invalid brand'),
    ],
    async (req, res) => {
        if (sendValidationErrors(req, res)) return undefined;

        const { name, phone, whatsapp_number, avatar_url, location, bio, city, budget_max, preferred_brands } = req.body;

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
                values.push(phone && phone.trim() ? phone.trim() : null);
            }
            if (whatsapp_number !== undefined) {
                updateFields.push(`whatsapp_number = $${i++}`);
                values.push(whatsapp_number && whatsapp_number.trim() ? whatsapp_number.trim() : null);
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
                        return res.status(400).json({
                            success: false,
                            message: 'One or more selected brands are not in the catalogue',
                        });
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
            const query = `UPDATE users SET ${updateFields.join(', ')} WHERE id = $${i} RETURNING id, name, email, phone, whatsapp_number, user_type, avatar_url, location, bio, city, budget_max, preferred_brands, created_at`;
            const result = await pool.query(query, values);

            return res.json({
                success: true,
                user: serializeUser(result.rows[0]),
            });
        } catch (err) {
            console.error(err.message);
            return res.status(500).json({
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
                'UPDATE users SET avatar_url = $1 WHERE id = $2 RETURNING id, name, email, phone, whatsapp_number, user_type, avatar_url, location, bio, city, budget_max, preferred_brands, created_at',
                [avatarUrl, req.user.id]
            );
            return res.json({ success: true, user: serializeUser(result.rows[0]) });
        } catch (e) {
            console.error(e.message);
            return res.status(500).json({ success: false, message: 'Server error' });
        }
    });
});

// @route   POST api/auth/logout
// @desc    Logout user (client-side; no server state)
// @access  Public
router.post('/logout', (_req, res) => {
    res.json({
        success: true,
        message: 'Logged out successfully',
    });
});

module.exports = router;
