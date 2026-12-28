const jwt = require('jsonwebtoken');
const pool = require('../db');

const extractToken = (req) => {
    const headerToken = req.header('x-auth-token');
    if (headerToken && headerToken.trim()) return headerToken.trim();
    const authHeader = req.header('authorization');
    if (authHeader && /^Bearer\s+/i.test(authHeader)) {
        const bearer = authHeader.replace(/^Bearer\s+/i, '').trim();
        if (bearer) return bearer;
    }
    return null;
};

const authMiddleware = async (req, res, next) => {
    if (!process.env.JWT_SECRET) {
        return res.status(500).json({
            success: false,
            message: 'Server auth configuration error',
        });
    }

    const token = extractToken(req);

    if (!token) {
        return res.status(401).json({
            success: false,
            message: 'No token, authorization denied',
        });
    }

    let decoded;
    try {
        decoded = jwt.verify(token, process.env.JWT_SECRET);
    } catch (err) {
        if (err && err.name === 'TokenExpiredError') {
            return res.status(401).json({
                success: false,
                code: 'TOKEN_EXPIRED',
                message: 'Session expired. Please sign in again.',
            });
        }
        return res.status(401).json({
            success: false,
            message: 'Token is not valid',
        });
    }

    if (!decoded || !decoded.user || !decoded.user.id) {
        return res.status(401).json({
            success: false,
            message: 'Token is not valid',
        });
    }

    // Tokens issued by /login and /signup include `tv` (token_version).
    // Verify against the DB so password resets and account deactivations
    // immediately revoke existing sessions.
    if (decoded.user.tv !== undefined) {
        try {
            const { rows } = await pool.query(
                'SELECT is_active, token_version FROM users WHERE id = $1',
                [decoded.user.id]
            );
            if (!rows.length) {
                return res.status(401).json({
                    success: false,
                    message: 'Session is no longer valid. Please sign in again.',
                });
            }
            const account = rows[0];
            if (!account.is_active) {
                return res.status(403).json({
                    success: false,
                    code: 'ACCOUNT_DEACTIVATED',
                    message: 'Your account has been deactivated. Please contact support.',
                });
            }
            if (Number(account.token_version ?? 0) !== Number(decoded.user.tv)) {
                return res.status(401).json({
                    success: false,
                    code: 'SESSION_REVOKED',
                    message: 'Your session has expired because your password was changed. Please sign in again.',
                });
            }
        } catch (err) {
            console.error('Auth session verification error:', err.message);
            return res.status(500).json({
                success: false,
                message: 'Server error',
            });
        }
    }

    req.user = decoded.user;
    return next();
};

// Role-based authorization middleware
const authorize = (...roles) => {
    return (req, res, next) => {
        if (!req.user || !roles.includes(req.user.user_type)) {
            return res.status(403).json({
                success: false,
                message: `User role ${req.user?.user_type || 'unknown'} is not authorized to access this route`,
            });
        }
        return next();
    };
};

module.exports = { authMiddleware, authorize };
