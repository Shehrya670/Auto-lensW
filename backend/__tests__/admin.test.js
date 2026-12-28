/**
 * AutoLens Phase 9 Tests — Platform Admin Console RBAC, Dealership Moderation Notes,
 * Signed Document Vault URLs, CV Dispute Removal, Self-Lockout & Last-Admin Guards,
 * Referenced Brand Soft-Deactivation & Paginated Audit Log
 */
process.env.JWT_SECRET = 'test-secret-key';
process.env.NODE_ENV = 'test';

const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const request = require('supertest');

jest.mock('../db', () => ({
    query: jest.fn(),
    connect: jest.fn(),
}));

const pool = require('../db');
const app = require('../server');

const adminToken = jwt.sign({ user: { id: 1, email: 'admin@autolens.pk', user_type: 'admin' } }, process.env.JWT_SECRET);
const sellerToken = jwt.sign({ user: { id: 9, email: 'seller@autolens.pk', user_type: 'seller' } }, process.env.JWT_SECRET);

describe('Phase 9 — Platform Admin Console (/api/admin)', () => {
    let activeAdmins;
    let brandRefs;

    beforeEach(() => {
        jest.clearAllMocks();
        activeAdmins = 1;
        brandRefs = 3;

        pool.query.mockImplementation(async (sql, params = []) => {
            const q = String(sql);

            if (q.includes('UPDATE dealers') && q.includes('SET verification_status = $1')) {
                return { rows: [{ id: params[2], owner_user_id: 22, business_name: 'Capital Motors', slug: 'capital-motors', verification_status: params[0], verification_notes: params[1] }] };
            }

            if (q.includes('FROM vehicle_documents WHERE id = $1')) {
                return { rows: [{ id: params[0], vehicle_id: 50, doc_type: 'excise_card', vault_storage_key: 'vault/excise/50.jpg' }] };
            }

            if (q.includes('UPDATE defect_disputes') && q.includes("status = 'open'")) {
                return { rows: [{ id: params[3], defect_id: 77, vehicle_id: 50, seller_user_id: 9, status: params[0], resolution_notes: params[2] }] };
            }

            if (q.includes('SELECT id, email, user_type, is_active FROM users WHERE id = $1')) {
                if (params[0] === 1) return { rows: [{ id: 1, email: 'admin@autolens.pk', user_type: 'admin', is_active: true }] };
                if (params[0] === 2) return { rows: [{ id: 2, email: 'other-admin@autolens.pk', user_type: 'admin', is_active: true }] };
                return { rows: [{ id: params[0], email: 'user@autolens.pk', user_type: 'seller', is_active: true }] };
            }

            if (q.includes("COUNT(*)::int AS n FROM users WHERE user_type = 'admin'")) {
                return { rows: [{ n: activeAdmins }] };
            }

            if (q.includes('UPDATE users') && q.includes('SET user_type = $1')) {
                return { rows: [{ id: params[2], name: 'Updated', email: 'u@autolens.pk', user_type: params[0], is_active: params[1] }] };
            }

            if (q.includes('COUNT(*)::int AS n FROM car_models WHERE brand_id = $1')) {
                return { rows: [{ n: brandRefs }] };
            }

            if (q.includes('UPDATE car_brands SET is_active = false')) {
                return { rows: [{ id: params[0], name: 'Toyota', is_active: false }] };
            }

            if (q.includes('SELECT COUNT(*)::int AS total FROM audit_logs')) {
                return { rows: [{ total: 1 }] };
            }

            if (q.includes('FROM audit_logs a')) {
                return { rows: [{ id: 10, action: 'admin.dealer_approve', entity_type: 'dealer', entity_id: 11, actor_email: 'admin@autolens.pk', created_at: new Date().toISOString() }] };
            }

            return { rows: [] };
        });
    });

    test('blocks non-admin roles with 403', async () => {
        const res = await request(app)
            .get('/api/admin/overview')
            .set('Authorization', `Bearer ${sellerToken}`);
        expect(res.status).toBe(403);
    });

    test('requires mandatory notes on dealer reject/suspend and approves cleanly', async () => {
        const noNotes = await request(app)
            .post('/api/admin/dealers/11/moderate')
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ action: 'suspend' });
        expect(noNotes.status).toBe(400);
        expect(noNotes.body.code).toBe('MANDATORY_NOTES_REQUIRED');

        const suspended = await request(app)
            .post('/api/admin/dealers/11/moderate')
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ action: 'suspend', notes: 'Repeated tampered auction sheets uploaded.' });
        expect(suspended.status).toBe(200);
        expect(suspended.body.dealer.verification_status).toBe('suspended');
    });

    test('issues <= 10 min signed vault URL for admin and resolves CV dispute by dismissing false positive', async () => {
        const docRes = await request(app)
            .get('/api/admin/documents/4/signed-url')
            .set('Authorization', `Bearer ${adminToken}`);
        expect(docRes.status).toBe(200);
        expect(docRes.body.ttl_seconds).toBeLessThanOrEqual(600);
        expect(docRes.body.signed_url).toContain('sig=');

        const dispRes = await request(app)
            .post('/api/admin/disputes/3/resolve')
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ decision: 'removed', resolution_notes: 'Verified overhead light reflection, not a dent.' });
        expect(dispRes.status).toBe(200);
        expect(pool.query).toHaveBeenCalledWith(
            expect.stringContaining('UPDATE vehicle_defects SET is_dismissed = true'),
            [77]
        );
    });

    test('prevents self-demotion/self-suspension and protects the last active admin', async () => {
        const selfDemote = await request(app)
            .put('/api/admin/users/1')
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ user_type: 'buyer' });
        expect(selfDemote.status).toBe(400);
        expect(selfDemote.body.code).toBe('SELF_LOCKOUT_BLOCKED');

        activeAdmins = 1;
        const lastAdmin = await request(app)
            .put('/api/admin/users/2')
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ is_active: false });
        expect(lastAdmin.status).toBe(409);
        expect(lastAdmin.body.code).toBe('LAST_ADMIN_PROTECTED');
    });

    test('deactivates referenced brand instead of hard-deleting and returns paginated audit log', async () => {
        const delRes = await request(app)
            .delete('/api/admin/taxonomy/brands/5')
            .set('Authorization', `Bearer ${adminToken}`);
        expect(delRes.status).toBe(200);
        expect(delRes.body.mode).toBe('deactivated');

        const auditRes = await request(app)
            .get('/api/admin/audit?page=1&limit=10')
            .set('Authorization', `Bearer ${adminToken}`);
        expect(auditRes.status).toBe(200);
        expect(auditRes.body.entries[0].action).toBe('admin.dealer_approve');
    });

    test('separates /api/auth/admin/login from normal /api/auth/login cleanly', async () => {
        const hash = await bcrypt.hash('admin1234', 4);
        pool.query.mockImplementation(async (sql, params = []) => {
            const q = String(sql);
            if (q.includes('SELECT * FROM users WHERE LOWER(email) = LOWER($1)')) {
                if (params[0] === 'admin@autolens.com') {
                    return { rows: [{ id: 1, name: 'Admin', email: 'admin@autolens.com', password: hash, user_type: 'admin', is_active: true, token_version: 0 }] };
                }
                return { rows: [{ id: 2, name: 'Buyer', email: 'buyer@autolens.com', password: hash, user_type: 'buyer', is_active: true, token_version: 0 }] };
            }
            return { rows: [] };
        });

        // Admin blocked from normal consumer login
        const adminOnNormal = await request(app)
            .post('/api/auth/login')
            .send({ email: 'admin@autolens.com', password: 'admin1234' });
        expect(adminOnNormal.status).toBe(403);
        expect(adminOnNormal.body.code).toBe('USE_ADMIN_PORTAL');

        // Normal buyer blocked from admin login
        const buyerOnAdmin = await request(app)
            .post('/api/auth/admin/login')
            .send({ email: 'buyer@autolens.com', password: 'admin1234' });
        expect(buyerOnAdmin.status).toBe(403);
        expect(buyerOnAdmin.body.code).toBe('ADMIN_PORTAL_ONLY');

        // Admin succeeds on dedicated /api/auth/admin/login
        const adminOk = await request(app)
            .post('/api/auth/admin/login')
            .send({ email: 'admin@autolens.com', password: 'admin1234' });
        expect(adminOk.status).toBe(200);
        expect(adminOk.body.user.user_type).toBe('admin');
        expect(adminOk.body.token).toBeTruthy();
    });
});
