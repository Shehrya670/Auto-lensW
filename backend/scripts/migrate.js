/**
 * Applies SQL files from backend/migrations in filename order, once each.
 * Applied migrations are recorded in schema_migrations. An advisory lock makes
 * concurrent runs (several backend replicas starting together) safe.
 *
 * Usage: node scripts/migrate.js          (uses the same DB env vars as db.js)
 * Optional: SEED_DEMO_DATA=true also runs the demo seed afterwards.
 */
const fs = require('fs');
const path = require('path');

const MIGRATIONS_DIR = path.resolve(__dirname, '..', 'migrations');
const LOCK_KEY = 7340211; // arbitrary, stable

async function migrate(pool, { log = console.log } = {}) {
    const client = await pool.connect();
    try {
        await client.query('SELECT pg_advisory_lock($1)', [LOCK_KEY]);
        await client.query(`
            CREATE TABLE IF NOT EXISTS schema_migrations (
                filename   TEXT PRIMARY KEY,
                applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
            )`);

        const { rows } = await client.query('SELECT filename FROM schema_migrations');
        const applied = new Set(rows.map((r) => r.filename));
        const files = fs.readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql')).sort();

        let count = 0;
        for (const file of files) {
            if (applied.has(file)) continue;
            const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
            log(`[migrate] applying ${file}`);
            await client.query('BEGIN');
            try {
                await client.query(sql);
                await client.query('INSERT INTO schema_migrations (filename) VALUES ($1)', [file]);
                await client.query('COMMIT');
                count += 1;
            } catch (err) {
                await client.query('ROLLBACK');
                throw new Error(`Migration ${file} failed: ${err.message}`);
            }
        }
        log(count ? `[migrate] ${count} migration(s) applied` : '[migrate] schema is up to date');
        return count;
    } finally {
        await client.query('SELECT pg_advisory_unlock($1)', [LOCK_KEY]).catch(() => {});
        client.release();
    }
}

module.exports = { migrate };

if (require.main === module) {
    require('dotenv').config({ path: path.resolve(__dirname, '..', '.env') });
    const { Pool } = require('pg');
    // Prefer direct (unpooled) connection for advisory locks on Neon/PgBouncer
    const pool = process.env.DATABASE_URL_UNPOOLED
        ? new Pool({
              connectionString: process.env.DATABASE_URL_UNPOOLED,
              ssl: { rejectUnauthorized: false },
              connectionTimeoutMillis: 15000,
          })
        : require('../db');
    (async () => {
        try {
            await migrate(pool);
            if (process.env.SEED_DEMO_DATA === 'true') {
                const { seedDemo } = require('./seed-demo');
                await seedDemo(pool);
            }
            await pool.end();
        } catch (err) {
            console.error(err.message);
            await pool.end().catch(() => {});
            process.exit(1);
        }
    })();
}
