const request = require('supertest');
const app = require('../server');

jest.mock('../db', () => ({ query: jest.fn() }));
const pool = require('../db');

describe('Backend server endpoints (AutoLens v2.0)', () => {
  test('GET / returns welcome payload', async () => {
    const res = await request(app).get('/');
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('message');
    expect(res.body).toHaveProperty('version', '2.0.0');
  });

  test('GET /healthz returns ok', async () => {
    const res = await request(app).get('/healthz');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok', service: 'auto-lens-backend', version: '2.0.0' });
  });

  test('GET /readyz returns ready when DB responds', async () => {
    pool.query.mockResolvedValueOnce({ rows: [{ '?column?': 1 }] });
    const res = await request(app).get('/readyz');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ready' });
  });

  test('GET /readyz returns 503 when DB unavailable', async () => {
    pool.query.mockRejectedValueOnce(new Error('DB down'));
    const res = await request(app).get('/readyz');
    expect(res.status).toBe(503);
    expect(res.body).toHaveProperty('status', 'not_ready');
  });

  test('GET /api/taxonomy/brands returns active shared taxonomy brands', async () => {
    pool.query.mockResolvedValueOnce({ rows: [{ id: 1, name: 'Toyota', slug: 'toyota' }] });
    const res = await request(app).get('/api/taxonomy/brands');
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('success', true);
    expect(res.body.brands).toHaveLength(1);
  });

  test('GET /api/finance/presets returns seeded financing rate presets', async () => {
    pool.query.mockResolvedValueOnce({ rows: [{ id: 1, bank_label: 'Islamic Ijarah', annual_rate_pct: '17.75' }] });
    const res = await request(app).get('/api/finance/presets');
    expect(res.status).toBe(200);
    expect(res.body.presets[0].annual_rate_pct).toBe(17.75);
  });

  test('Unknown route returns 404 JSON', async () => {
    const res = await request(app).get('/this-route-does-not-exist');
    expect(res.status).toBe(404);
    expect(res.body).toHaveProperty('error', 'Route not found');
  });
});
