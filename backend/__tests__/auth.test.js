process.env.JWT_SECRET = 'test-auth-secret-key';

const crypto = require('crypto');
const request = require('supertest');
const jwt = require('jsonwebtoken');

// Stateful in-memory PostgreSQL double supporting users, password_reset_tokens,
// audit_logs, and real BEGIN / COMMIT / ROLLBACK transactions.
const state = {
    users: [],
    tokens: [],
    audits: [],
    nextUserId: 1,
    nextTokenId: 1,
    forceInsertError: null,
};

function resetState() {
    state.users = [];
    state.tokens = [];
    state.audits = [];
    state.nextUserId = 1;
    state.nextTokenId = 1;
    state.forceInsertError = null;
}

function executeSql(sql, params = [], db = state) {
    const q = sql.replace(/\s+/g, ' ').trim();

    if (/^SELECT id FROM users WHERE LOWER\(email\) = LOWER\(\$1\)$/i.test(q)) {
        const match = db.users.find((u) => u.email.toLowerCase() === String(params[0]).toLowerCase());
        return { rows: match ? [{ id: match.id }] : [] };
    }

    if (/^SELECT \* FROM users WHERE LOWER\(email\) = LOWER\(\$1\)$/i.test(q)) {
        const match = db.users.find((u) => u.email.toLowerCase() === String(params[0]).toLowerCase());
        return { rows: match ? [{ ...match }] : [] };
    }

    if (/^SELECT id, name, email, is_active FROM users WHERE LOWER\(email\) = LOWER\(\$1\)$/i.test(q)) {
        const match = db.users.find((u) => u.email.toLowerCase() === String(params[0]).toLowerCase());
        return {
            rows: match
                ? [{ id: match.id, name: match.name, email: match.email, is_active: match.is_active }]
                : [],
        };
    }

    if (/^INSERT INTO users \(name, email, password, phone, user_type\)/i.test(q)) {
        if (db.forceInsertError) {
            const err = db.forceInsertError;
            db.forceInsertError = null;
            throw err;
        }
        const [name, email, password, phone, user_type] = params;
        if (db.users.some((u) => u.email.toLowerCase() === email.toLowerCase())) {
            const err = new Error('duplicate key value violates unique constraint');
            err.code = '23505';
            throw err;
        }
        const user = {
            id: db.nextUserId++,
            name,
            email,
            password,
            phone,
            whatsapp_number: null,
            user_type,
            avatar_url: null,
            location: null,
            bio: null,
            city: null,
            budget_max: null,
            preferred_brands: [],
            is_active: true,
            token_version: 0,
            password_changed_at: null,
            last_login: null,
            created_at: new Date().toISOString(),
        };
        db.users.push(user);
        return { rows: [{ ...user }] };
    }

    if (/^UPDATE users SET last_login = CURRENT_TIMESTAMP WHERE id = \$1$/i.test(q)) {
        const u = db.users.find((x) => x.id === params[0]);
        if (u) u.last_login = new Date().toISOString();
        return { rows: [] };
    }

    if (/^SELECT is_active, token_version FROM users WHERE id = \$1$/i.test(q)) {
        const u = db.users.find((x) => x.id === params[0]);
        return { rows: u ? [{ is_active: u.is_active, token_version: u.token_version }] : [] };
    }

    if (/^SELECT id, name, email, phone, whatsapp_number, user_type, avatar_url/i.test(q)) {
        const u = db.users.find((x) => x.id === params[0]);
        return { rows: u ? [{ ...u }] : [] };
    }

    if (/^UPDATE users SET .* WHERE id = \$\d+ RETURNING/i.test(q)) {
        const userId = params[params.length - 1];
        const u = db.users.find((x) => x.id === userId);
        if (!u) return { rows: [] };
        const setClause = q.match(/^UPDATE users SET (.*) WHERE id = \$\d+/i)[1];
        setClause.split(',').forEach((part) => {
            const [col, ph] = part.trim().split('=').map((s) => s.trim());
            const idx = Number(ph.replace('$', '')) - 1;
            u[col] = params[idx];
        });
        return { rows: [{ ...u }] };
    }

    if (/^UPDATE password_reset_tokens SET used_at = now\(\) WHERE user_id = \$1 AND used_at IS NULL$/i.test(q)) {
        db.tokens.forEach((t) => {
            if (t.user_id === params[0] && t.used_at === null) t.used_at = new Date().toISOString();
        });
        return { rows: [] };
    }

    if (/^INSERT INTO password_reset_tokens/i.test(q)) {
        const [user_id, token_hash, expiresMinutes, created_ip] = params;
        const row = {
            id: db.nextTokenId++,
            user_id,
            token_hash,
            expires_at: new Date(Date.now() + Number(expiresMinutes) * 60 * 1000).toISOString(),
            used_at: null,
            created_ip,
            created_at: new Date().toISOString(),
        };
        db.tokens.push(row);
        return { rows: [{ ...row }] };
    }

    if (/FROM password_reset_tokens t JOIN users u ON u\.id = t\.user_id WHERE t\.token_hash = \$1/i.test(q)) {
        const t = db.tokens.find((x) => x.token_hash === params[0]);
        if (!t) return { rows: [] };
        const u = db.users.find((x) => x.id === t.user_id);
        if (!u) return { rows: [] };
        return {
            rows: [
                {
                    id: t.id,
                    user_id: t.user_id,
                    expires_at: t.expires_at,
                    used_at: t.used_at,
                    current_password: u.password,
                    is_active: u.is_active,
                },
            ],
        };
    }

    if (/^UPDATE password_reset_tokens SET used_at = now\(\) WHERE id = \$1 AND used_at IS NULL AND expires_at > now\(\) RETURNING id$/i.test(q)) {
        const t = db.tokens.find((x) => x.id === params[0]);
        if (!t || t.used_at !== null || new Date(t.expires_at) <= new Date()) {
            return { rows: [] };
        }
        t.used_at = new Date().toISOString();
        return { rows: [{ id: t.id }] };
    }

    if (/^UPDATE users SET password = \$1, token_version = COALESCE\(token_version, 0\) \+ 1, password_changed_at = now\(\) WHERE id = \$2$/i.test(q)) {
        const u = db.users.find((x) => x.id === params[1]);
        if (u) {
            u.password = params[0];
            u.token_version = (u.token_version || 0) + 1;
            u.password_changed_at = new Date().toISOString();
        }
        return { rows: [] };
    }

    if (/^INSERT INTO audit_logs/i.test(q)) {
        db.audits.push({ actor: params[0], action: params[1], entity: params[2], entityId: params[3], metadata: params[4] });
        return { rows: [] };
    }

    return { rows: [] };
}

jest.mock('../db', () => ({ query: jest.fn(), connect: jest.fn() }));

jest.mock('../services/emailService', () => ({
    sendPasswordResetEmail: jest.fn(async ({ token }) => ({
        provider: 'console',
        resetUrl: `http://localhost:3000/reset-password?token=${token}`,
    })),
}));

const pool = require('../db');
const emailService = require('../services/emailService');
const app = require('../server');

beforeEach(() => {
    resetState();
    pool.query.mockImplementation(async (sql, params) => executeSql(sql, params, state));
    pool.connect.mockImplementation(async () => {
        let txCopy = null;
        return {
            query: jest.fn(async (sql, params) => {
                const trimmed = sql.trim().toUpperCase();
                if (trimmed === 'BEGIN') {
                    txCopy = JSON.parse(JSON.stringify(state));
                    return { rows: [] };
                }
                if (trimmed === 'COMMIT') {
                    if (txCopy) {
                        state.users = txCopy.users;
                        state.tokens = txCopy.tokens;
                        state.audits = txCopy.audits;
                        state.nextUserId = txCopy.nextUserId;
                        state.nextTokenId = txCopy.nextTokenId;
                        txCopy = null;
                    }
                    return { rows: [] };
                }
                if (trimmed === 'ROLLBACK') {
                    txCopy = null;
                    return { rows: [] };
                }
                return executeSql(sql, params, txCopy || state);
            }),
            release: jest.fn(),
        };
    });
    emailService.sendPasswordResetEmail.mockClear();
    process.env.JWT_SECRET = 'test-auth-secret-key';
});

describe('POST /api/auth/signup', () => {
    test('registers buyer with empty optional phone, formatted phone, and defaults omitted role to buyer', async () => {
        const res1 = await request(app).post('/api/auth/signup').send({
            name: '  Amina Tariq  ',
            email: '  Amina.Tariq+buyer@Example.COM  ',
            password: 'Password1',
            phone: '',
        });
        expect(res1.status).toBe(201);
        expect(res1.body.success).toBe(true);
        expect(res1.body.token).toBeTruthy();
        expect(res1.body.user).toMatchObject({
            name: 'Amina Tariq',
            email: 'amina.tariq+buyer@example.com',
            phone: null,
            user_type: 'buyer',
        });

        const res2 = await request(app).post('/api/auth/signup').send({
            name: 'Bilal Motors',
            email: 'bilal@example.com',
            password: 'Password2',
            phone: '+92 300 1234567',
            user_type: 'dealer',
        });
        expect(res2.status).toBe(201);
        expect(res2.body.user.user_type).toBe('dealer');
        expect(res2.body.user.phone).toBe('+92 300 1234567');
    });

    test('rejects admin role escalation and invalid roles', async () => {
        const adminRes = await request(app).post('/api/auth/signup').send({
            name: 'Mallory',
            email: 'mallory@example.com',
            password: 'Password1',
            user_type: 'admin',
        });
        expect(adminRes.status).toBe(400);
        expect(state.users).toHaveLength(0);
    });

    test('blocks duplicate email (case-insensitive) and handles concurrent 23505 race condition', async () => {
        await request(app).post('/api/auth/signup').send({
            name: 'Ali Raza',
            email: 'ali@example.com',
            password: 'Password1',
        });

        const dup = await request(app).post('/api/auth/signup').send({
            name: 'Ali Copy',
            email: 'ALI@EXAMPLE.COM',
            password: 'Password1',
        });
        expect(dup.status).toBe(409);
        expect(dup.body.message).toMatch(/already exists/i);

        // Simulate race where SELECT returned empty but INSERT hits unique constraint
        const err23505 = new Error('unique violation');
        err23505.code = '23505';
        state.forceInsertError = err23505;
        const race = await request(app).post('/api/auth/signup').send({
            name: 'Race User',
            email: 'race@example.com',
            password: 'Password1',
        });
        expect(race.status).toBe(409);
    });

    test.each([
        ['missing name', { email: 'a@b.com', password: 'Password1' }, /name/i],
        ['1-char name', { name: 'A', email: 'a@b.com', password: 'Password1' }, /between 2 and 100/i],
        ['overlong name', { name: 'A'.repeat(101), email: 'a@b.com', password: 'Password1' }, /between 2 and 100/i],
        ['invalid email', { name: 'Ali', email: 'not-an-email', password: 'Password1' }, /valid email/i],
        ['overlong email', { name: 'Ali', email: `${'a'.repeat(95)}@b.com`, password: 'Password1' }, /too long/i],
        ['short password', { name: 'Ali', email: 'a@b.com', password: 'Ab1' }, /between 6 and 128/i],
        ['overlong password', { name: 'Ali', email: 'a@b.com', password: `A1${'x'.repeat(130)}` }, /between 6 and 128/i],
        ['password missing number', { name: 'Ali', email: 'a@b.com', password: 'PasswordOnly' }, /letter and one number/i],
        ['password missing letter', { name: 'Ali', email: 'a@b.com', password: '12345678' }, /letter and one number/i],
        ['invalid phone', { name: 'Ali', email: 'a@b.com', password: 'Password1', phone: '123-abc' }, /valid phone/i],
        ['non-string payload', { name: { $ne: '' }, email: 123, password: ['x'] }, /name|email|password/i],
    ])('rejects invalid signup input: %s', async (_label, body, msgPattern) => {
        const res = await request(app).post('/api/auth/signup').send(body);
        expect(res.status).toBe(400);
        expect(res.body.success).toBe(false);
        expect(res.body.message).toMatch(msgPattern);
    });

    test('returns 500 gracefully when JWT_SECRET is missing', async () => {
        delete process.env.JWT_SECRET;
        const res = await request(app).post('/api/auth/signup').send({
            name: 'No Secret',
            email: 'nosecret@example.com',
            password: 'Password1',
        });
        expect(res.status).toBe(500);
        expect(res.body.message).toMatch(/JWT_SECRET/i);
    });
});

describe('POST /api/auth/login & session enforcement', () => {
    beforeEach(async () => {
        await request(app).post('/api/auth/signup').send({
            name: 'Sara Khan',
            email: 'sara@example.com',
            password: 'Password1',
        });
    });

    test('authenticates with case-insensitive / padded email, updates last_login, and works on /me', async () => {
        const login = await request(app).post('/api/auth/login').send({
            email: '  SARA@Example.com ',
            password: 'Password1',
        });
        expect(login.status).toBe(200);
        expect(login.body.token).toBeTruthy();
        expect(state.users[0].last_login).toBeTruthy();

        const meHeader = await request(app).get('/api/auth/me').set('x-auth-token', login.body.token);
        expect(meHeader.status).toBe(200);
        expect(meHeader.body.user.email).toBe('sara@example.com');

        const meBearer = await request(app)
            .get('/api/auth/me')
            .set('Authorization', `Bearer ${login.body.token}`);
        expect(meBearer.status).toBe(200);
    });

    test('returns identical 401 error for unknown email and wrong password (prevents enumeration)', async () => {
        const badEmail = await request(app).post('/api/auth/login').send({
            email: 'nobody@example.com',
            password: 'Password1',
        });
        const badPass = await request(app).post('/api/auth/login').send({
            email: 'sara@example.com',
            password: 'WrongPassword9',
        });
        expect(badEmail.status).toBe(401);
        expect(badPass.status).toBe(401);
        expect(badEmail.body.message).toBe(badPass.body.message);
    });

    test('blocks deactivated accounts on both login and existing active JWTs', async () => {
        const login = await request(app).post('/api/auth/login').send({
            email: 'sara@example.com',
            password: 'Password1',
        });
        const existingToken = login.body.token;

        // Deactivate account after login
        state.users[0].is_active = false;

        // Existing token is immediately rejected
        const me = await request(app).get('/api/auth/me').set('x-auth-token', existingToken);
        expect(me.status).toBe(403);
        expect(me.body.code).toBe('ACCOUNT_DEACTIVATED');

        // Login with correct password returns 403
        const loginRightPass = await request(app).post('/api/auth/login').send({
            email: 'sara@example.com',
            password: 'Password1',
        });
        expect(loginRightPass.status).toBe(403);

        // Login with wrong password still returns 401 (does not leak deactivated status)
        const loginWrongPass = await request(app).post('/api/auth/login').send({
            email: 'sara@example.com',
            password: 'WrongPassword9',
        });
        expect(loginWrongPass.status).toBe(401);
    });

    test('rejects missing, tampered, malformed, and expired JWTs cleanly', async () => {
        expect((await request(app).get('/api/auth/me')).status).toBe(401);
        expect((await request(app).get('/api/auth/me').set('x-auth-token', 'not.a.jwt')).status).toBe(401);

        const expired = jwt.sign({ user: { id: 1, user_type: 'buyer', tv: 0 } }, 'test-auth-secret-key', {
            expiresIn: -10,
        });
        const expRes = await request(app).get('/api/auth/me').set('x-auth-token', expired);
        expect(expRes.status).toBe(401);
        expect(expRes.body.code).toBe('TOKEN_EXPIRED');

        const malformed = jwt.sign({ foo: 'bar' }, 'test-auth-secret-key');
        expect((await request(app).get('/api/auth/me').set('x-auth-token', malformed)).status).toBe(401);
    });

    test('PUT /api/auth/me allows clearing phone number to empty string', async () => {
        const login = await request(app).post('/api/auth/login').send({
            email: 'sara@example.com',
            password: 'Password1',
        });
        const setPhone = await request(app)
            .put('/api/auth/me')
            .set('x-auth-token', login.body.token)
            .send({ phone: '+92 300 9876543' });
        expect(setPhone.status).toBe(200);
        expect(setPhone.body.user.phone).toBe('+92 300 9876543');

        const clearPhone = await request(app)
            .put('/api/auth/me')
            .set('x-auth-token', login.body.token)
            .send({ phone: '' });
        expect(clearPhone.status).toBe(200);
        expect(clearPhone.body.user.phone).toBeNull();
    });
});

describe('Forgot password & reset password full lifecycle + edge cases', () => {
    let oldSessionToken;

    beforeEach(async () => {
        const signup = await request(app).post('/api/auth/signup').send({
            name: 'Usman Malik',
            email: 'usman@example.com',
            password: 'OldPassword1',
        });
        oldSessionToken = signup.body.token;
    });

    test('prevents email enumeration for nonexistent and deactivated accounts', async () => {
        const unknown = await request(app)
            .post('/api/auth/forgot-password')
            .send({ email: 'doesnotexist@example.com' });
        expect(unknown.status).toBe(200);
        expect(unknown.body.success).toBe(true);
        expect(unknown.body.dev_reset_url).toBeUndefined();
        expect(state.tokens).toHaveLength(0);
        expect(emailService.sendPasswordResetEmail).not.toHaveBeenCalled();

        state.users[0].is_active = false;
        const inactive = await request(app)
            .post('/api/auth/forgot-password')
            .send({ email: 'usman@example.com' });
        expect(inactive.status).toBe(200);
        expect(inactive.body.message).toBe(unknown.body.message);
        expect(state.tokens).toHaveLength(0);
        expect(emailService.sendPasswordResetEmail).not.toHaveBeenCalled();
    });

    test('validates email format on forgot-password', async () => {
        const empty = await request(app).post('/api/auth/forgot-password').send({ email: '   ' });
        expect(empty.status).toBe(400);
        const bad = await request(app).post('/api/auth/forgot-password').send({ email: 'bad-email' });
        expect(bad.status).toBe(400);
    });

    test('stores only SHA-256 hash, invalidates prior tokens on re-request, never exposes dev link in test/prod', async () => {
        const first = await request(app)
            .post('/api/auth/forgot-password')
            .send({ email: '  USMAN@example.com ' });
        expect(first.status).toBe(200);
        expect(first.body.dev_reset_url).toBeUndefined();
        expect(emailService.sendPasswordResetEmail).toHaveBeenCalledTimes(1);

        const firstRawToken = emailService.sendPasswordResetEmail.mock.calls[0][0].token;
        expect(firstRawToken).toMatch(/^[a-f0-9]{64}$/);
        expect(state.tokens).toHaveLength(1);
        expect(state.tokens[0].token_hash).not.toBe(firstRawToken);
        expect(state.tokens[0].token_hash).toBe(
            crypto.createHash('sha256').update(firstRawToken).digest('hex')
        );

        // Requesting a second link invalidates the first
        const second = await request(app)
            .post('/api/auth/forgot-password')
            .send({ email: 'usman@example.com' });
        expect(second.status).toBe(200);
        expect(state.tokens).toHaveLength(2);
        expect(state.tokens[0].used_at).not.toBeNull();
        expect(state.tokens[1].used_at).toBeNull();

        const oldValidate = await request(app)
            .post('/api/auth/reset-password/validate')
            .send({ token: firstRawToken });
        expect(oldValidate.status).toBe(400);
        expect(oldValidate.body.reason).toBe('used');

        const secondRawToken = emailService.sendPasswordResetEmail.mock.calls[1][0].token;
        const newValidate = await request(app)
            .post('/api/auth/reset-password/validate')
            .send({ token: secondRawToken });
        expect(newValidate.status).toBe(200);
        expect(newValidate.body.valid).toBe(true);
    });

    test('exposes dev_reset_url ONLY in development console mode and never in production', async () => {
        const origEnv = process.env.NODE_ENV;
        try {
            process.env.NODE_ENV = 'development';
            const devRes = await request(app)
                .post('/api/auth/forgot-password')
                .send({ email: 'usman@example.com' });
            expect(devRes.status).toBe(200);
            expect(devRes.body.dev_reset_url).toMatch(/\/reset-password\?token=[a-f0-9]{64}$/);

            process.env.NODE_ENV = 'production';
            const prodRes = await request(app)
                .post('/api/auth/forgot-password')
                .send({ email: 'usman@example.com' });
            expect(prodRes.status).toBe(200);
            expect(prodRes.body.dev_reset_url).toBeUndefined();
        } finally {
            process.env.NODE_ENV = origEnv;
        }
    });

    test('handles invalid, expired, used, and inactive tokens on /validate and /reset-password', async () => {
        // Missing / malformed
        const malformed = await request(app)
            .post('/api/auth/reset-password/validate')
            .send({ token: 'short-token' });
        expect(malformed.status).toBe(400);
        expect(malformed.body.reason).toBe('invalid');

        // Unknown 64-char hex token
        const fakeHex = 'a'.repeat(64);
        const unknown = await request(app)
            .post('/api/auth/reset-password/validate')
            .send({ token: fakeHex });
        expect(unknown.status).toBe(400);
        expect(unknown.body.reason).toBe('invalid');

        // Create a real token, then expire it
        await request(app).post('/api/auth/forgot-password').send({ email: 'usman@example.com' });
        const rawToken = emailService.sendPasswordResetEmail.mock.calls[0][0].token;
        state.tokens[0].expires_at = new Date(Date.now() - 60_000).toISOString();

        const expValidate = await request(app)
            .post('/api/auth/reset-password/validate')
            .send({ token: rawToken });
        expect(expValidate.status).toBe(400);
        expect(expValidate.body.reason).toBe('expired');

        const expReset = await request(app)
            .post('/api/auth/reset-password')
            .send({ token: rawToken, password: 'NewPassword2' });
        expect(expReset.status).toBe(400);
        expect(expReset.body.reason).toBe('expired');

        // Make unexpired again, deactivate user
        state.tokens[0].expires_at = new Date(Date.now() + 600_000).toISOString();
        state.users[0].is_active = false;
        const inactiveValidate = await request(app)
            .post('/api/auth/reset-password/validate')
            .send({ token: rawToken });
        expect(inactiveValidate.status).toBe(403);
        expect(inactiveValidate.body.reason).toBe('inactive');

        const inactiveReset = await request(app)
            .post('/api/auth/reset-password')
            .send({ token: rawToken, password: 'NewPassword2' });
        expect(inactiveReset.status).toBe(403);
        expect(inactiveReset.body.reason).toBe('inactive');
    });

    test('complete end-to-end reset: rejects weak & same password without burning token, revokes old JWTs, blocks replay, allows login with new password', async () => {
        await request(app).post('/api/auth/forgot-password').send({ email: 'usman@example.com' });
        const rawToken = emailService.sendPasswordResetEmail.mock.calls[0][0].token;

        // Weak password rejected
        const weak = await request(app)
            .post('/api/auth/reset-password')
            .send({ token: rawToken, password: 'short' });
        expect(weak.status).toBe(400);
        expect(state.tokens[0].used_at).toBeNull();

        // Reusing current password rejected AND token remains unused (rolled back)
        const same = await request(app)
            .post('/api/auth/reset-password')
            .send({ token: rawToken, password: 'OldPassword1' });
        expect(same.status).toBe(400);
        expect(same.body.reason).toBe('same_password');
        expect(state.tokens[0].used_at).toBeNull();

        // Reset with valid new password succeeds
        const reset = await request(app)
            .post('/api/auth/reset-password')
            .send({ token: rawToken, password: 'BrandNewPass9' });
        expect(reset.status).toBe(200);
        expect(reset.body.success).toBe(true);
        expect(state.tokens[0].used_at).not.toBeNull();
        expect(state.users[0].token_version).toBe(1);
        expect(state.users[0].password_changed_at).toBeTruthy();
        expect(state.audits.some((a) => a.action === 'auth.password_reset_completed')).toBe(true);

        // Replay of the exact same token is rejected
        const replay = await request(app)
            .post('/api/auth/reset-password')
            .send({ token: rawToken, password: 'AnotherPass9' });
        expect(replay.status).toBe(400);
        expect(replay.body.reason).toBe('used');

        // Pre-reset JWT session is immediately revoked
        const staleSession = await request(app)
            .get('/api/auth/me')
            .set('x-auth-token', oldSessionToken);
        expect(staleSession.status).toBe(401);
        expect(staleSession.body.code).toBe('SESSION_REVOKED');

        // Old password no longer works
        const oldLogin = await request(app).post('/api/auth/login').send({
            email: 'usman@example.com',
            password: 'OldPassword1',
        });
        expect(oldLogin.status).toBe(401);

        // New password works and issues a fresh valid session
        const newLogin = await request(app).post('/api/auth/login').send({
            email: 'usman@example.com',
            password: 'BrandNewPass9',
        });
        expect(newLogin.status).toBe(200);
        const me = await request(app)
            .get('/api/auth/me')
            .set('x-auth-token', newLogin.body.token);
        expect(me.status).toBe(200);
        expect(me.body.user.email).toBe('usman@example.com');
    });
});
