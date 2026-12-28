#!/usr/bin/env node
/**
 * AutoLens Operator CLI — Bootstrap or promote a Platform Admin account.
 * Usage:
 *   npm run admin:create -- --email admin@autolens.pk [--name "Platform Admin"] [--password "StrongPassword!1"]
 *
 * Strictly CLI-only (public /api/auth/signup never accepts user_type='admin').
 */
const crypto = require('crypto');
const path = require('path');
const bcrypt = require('bcryptjs');
require('dotenv').config({ path: path.resolve(__dirname, '..', '.env') });
const pool = require('../db');

function parseArgs(argv) {
    const out = {};
    for (let i = 0; i < argv.length; i += 1) {
        const arg = argv[i];
        if (arg.startsWith('--')) {
            const key = arg.slice(2);
            const val = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : 'true';
            out[key] = val;
            if (val !== 'true') i += 1;
        }
    }
    return out;
}

async function run() {
    const args = parseArgs(process.argv.slice(2));
    const email = String(args.email || '').trim().toLowerCase();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        console.error('Usage: npm run admin:create -- --email admin@autolens.pk [--name "Admin"] [--password "StrongPass1!"]');
        process.exit(1);
    }

    try {
        const existing = await pool.query('SELECT id, email, name, user_type FROM users WHERE LOWER(email) = $1', [email]);
        if (existing.rows.length) {
            const u = existing.rows[0];
            if (args.password) {
                const pw = String(args.password);
                if (pw.length < 8) {
                    console.error('Error: --password must be at least 8 characters long.');
                    process.exit(1);
                }
                const hash = await bcrypt.hash(pw, 12);
                await pool.query(
                    `UPDATE users SET user_type = 'admin', is_active = true, password = $2, password_changed_at = now(), token_version = COALESCE(token_version, 0) + 1 WHERE id = $1`,
                    [u.id, hash]
                );
            } else {
                await pool.query(
                    `UPDATE users SET user_type = 'admin', is_active = true, token_version = COALESCE(token_version, 0) + 1 WHERE id = $1`,
                    [u.id]
                );
            }
            await pool.query(
                `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, meta)
                 VALUES ($1, 'admin.promoted_via_cli', 'user', $1, $2::jsonb)`,
                [u.id, JSON.stringify({ email })]
            ).catch(() => {});
            console.log(`Promoted existing user ${email} (id=${u.id}) to Platform Admin.`);
        } else {
            const name = String(args.name || 'AutoLens Admin').trim();
            let password = args.password ? String(args.password) : null;
            let generated = false;
            if (!password) {
                password = `AL!${crypto.randomBytes(9).toString('base64url')}9a`;
                generated = true;
            }
            if (password.length < 8) {
                console.error('Error: --password must be at least 8 characters long.');
                process.exit(1);
            }
            const hash = await bcrypt.hash(password, 12);
            const { rows: [created] } = await pool.query(
                `INSERT INTO users (name, email, password, user_type, is_active)
                 VALUES ($1, $2, $3, 'admin', true)
                 RETURNING id, email, name, user_type`,
                [name, email, hash]
            );
            await pool.query(
                `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, meta)
                 VALUES ($1, 'admin.created_via_cli', 'user', $1, $2::jsonb)`,
                [created.id, JSON.stringify({ email })]
            ).catch(() => {});
            console.log(`Created Platform Admin ${created.email} (id=${created.id}).`);
            if (generated) {
                console.log(`Temporary password (save now & rotate on first login): ${password}`);
            }
        }
    } catch (err) {
        console.error('Failed to provision admin:', err.message);
        process.exit(1);
    } finally {
        await pool.end().catch(() => {});
    }
}

if (require.main === module) {
    run();
}

module.exports = { parseArgs };
