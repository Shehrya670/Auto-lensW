const path = require('path');
const cors = require('cors');
const express = require('express');
const dotenv = require('dotenv');
const helmet = require('helmet');
const morgan = require('morgan');
const rateLimit = require('express-rate-limit');

dotenv.config({ path: path.resolve(__dirname, '.env') });
const pool = require('./db');

const app = express();
const PORT = parseInt(process.env.PORT || '5000', 10);
const isProduction = process.env.NODE_ENV === 'production';

if (!process.env.JWT_SECRET) {
    console.warn('JWT_SECRET is not set; auth endpoints will fail.');
}

if (isProduction) {
    app.set('trust proxy', 1);
}

const parseOrigins = () => {
    const envOrigins = (process.env.CLIENT_URLS || process.env.CLIENT_URL || '')
        .split(',')
        .map((origin) => origin.trim())
        .filter(Boolean);

    const devOrigins = ['http://localhost:3000', 'http://localhost:3001'];
    return [...new Set([...envOrigins, ...(isProduction ? [] : devOrigins)])];
};

const allowedOrigins = parseOrigins();

app.use(helmet());
app.use(morgan(isProduction ? 'combined' : 'dev'));
app.use(
    cors({
        origin: (origin, callback) => {
            if (!origin) return callback(null, true);
            if (allowedOrigins.includes('*') || allowedOrigins.includes(origin)) return callback(null, true);
            return callback(new Error('Not allowed by CORS'));
        },
        credentials: true,
    })
);
app.use(express.json({
    limit: '1mb',
    verify: (req, _res, buf) => {
        req.rawBody = buf;
    },
}));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));

const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: process.env.NODE_ENV === 'test' ? 1000 : 100,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, message: 'Too many authentication requests. Please try again later.' },
});
app.use('/api/auth', authLimiter);

// ── Core Auth, Account Security & Shared Taxonomy ────────────────────────────
const { verifyRouter, vehicleDocsRouter, showroomCertRouter } = require('./routes/verification');
const { storefrontRouter } = require('./routes/storefront');
const { taxRouter, savedSearchRouter, reportRouter } = require('./routes/marketplace3d');
const {
    savedVehiclesRouter,
    chatRouter,
    offersRouter,
    bookingsRouter,
    checklistRouter,
    financeRouter,
} = require('./routes/v2Deals');
const {
    historyAndInspectionRouter,
    valuationRouter,
    dealerReviewsRouter,
    accountSecurityRouter,
    scaleStubsRouter,
} = require('./routes/v2EdgeAndScale');
const {
    authExtRouter,
    stolenCheckRouter,
    trustRouter,
    dealerToolsRouter,
    syndicationRouter,
} = require('./routes/v2TrustAuthB2B');

app.use('/api/auth', require('./routes/auth'));
app.use('/api/auth', accountSecurityRouter);
app.use('/api/auth', authExtRouter);
app.use('/api/taxonomy', require('./routes/taxonomy'));

// ── Public Utilities (JDM Chassis Lookup & WhatsApp /og Preview Only) ────────
app.use('/api/verify', verifyRouter);
app.use('/api/verify', stolenCheckRouter);
app.use('/api', trustRouter);
app.use('/api/tax-schedules', taxRouter);
app.use('/api/finance', financeRouter);
app.use('/api/valuation', valuationRouter);

// ── AutoLens v2.0 3D Showroom, Capture, Pipeline & Marketplace ───────────────
app.use('/api/showroom', showroomCertRouter);
app.use('/api/showroom', require('./routes/showroom'));
app.use('/api/saved-searches', savedSearchRouter);
app.use('/api/saved-vehicles', savedVehiclesRouter);
app.use('/api/vehicles', require('./routes/processing'));
app.use('/api/vehicles', require('./routes/condition'));
app.use('/api/vehicles', require('./routes/voiceover'));
app.use('/api/vehicles', vehicleDocsRouter);
app.use('/api/vehicles', reportRouter);
app.use('/api/vehicles', syndicationRouter);
app.use('/api/vehicles', require('./routes/vehicles'));
app.use('/api/v2/vehicles', historyAndInspectionRouter);
app.use('/api/uploads', require('./routes/uploads'));
app.use('/api/internal/ai-worker', require('./routes/aiWebhook'));

// ── In-App Deal Flow, Privacy Chat, Bookings & Closing Checklist ─────────────
app.use('/api/chat', chatRouter);
app.use('/api/offers', offersRouter);
app.use('/api/bookings', bookingsRouter);
app.use('/api/deals', checklistRouter);

// ── B2B Dealer Portal, Storefronts, Admin Console & Notifications ────────────
app.use('/api/dealers', storefrontRouter);
app.use('/api/dealers', dealerReviewsRouter);
app.use('/api/dealer', dealerToolsRouter);
app.use('/api/dealer', require('./routes/dealer'));
app.use('/api/admin', require('./routes/admin'));
app.use('/api/notifications', require('./routes/notifications'));

// ── Phase 2 [SCALE] Clean Adapter Stubs ──────────────────────────────────────
app.use('/api/stubs', scaleStubsRouter);

app.get('/healthz', (_req, res) => {
    res.json({ status: 'ok', service: 'auto-lens-backend', version: '2.0.0' });
});

app.get('/readyz', async (_req, res) => {
    try {
        await pool.query('SELECT 1');
        res.json({ status: 'ready' });
    } catch {
        res.status(503).json({ status: 'not_ready', message: 'Database unavailable' });
    }
});

app.get('/', (_req, res) => {
    res.json({
        message: 'Welcome to AutoLens v2.0 API (Used & JDM 3D Verified Marketplace)',
        version: '2.0.0',
        status: 'running',
        endpoints: {
            auth: '/api/auth',
            taxonomy: '/api/taxonomy',
            showroom: '/api/showroom',
            vehicles: '/api/vehicles',
            chat: '/api/chat',
            offers: '/api/offers',
            bookings: '/api/bookings',
            finance: '/api/finance',
            valuation: '/api/valuation',
            verify: '/api/verify/jdm-chassis',
            dealers: '/api/dealers',
            admin: '/api/admin',
            stubs: '/api/stubs',
            health: '/healthz',
            ready: '/readyz',
        },
    });
});

app.use((_req, res) => {
    res.status(404).json({ success: false, error: 'Route not found' });
});

app.use((err, _req, res, _next) => {
    console.error('Global error:', err && err.stack ? err.stack : err);
    if (err && err.message === 'Not allowed by CORS') {
        return res.status(403).json({ success: false, error: 'CORS origin blocked' });
    }
    return res.status(500).json({
        success: false,
        error: 'Internal server error',
    });
});

if (require.main === module) {
    app.listen(PORT, () => {
        console.log(`AutoLens v2.0 API listening on port ${PORT}`);
        if (allowedOrigins.length > 0) {
            console.log(`CORS allowed origins: ${allowedOrigins.join(', ')}`);
        }
    });
}

module.exports = app;
