/**
 * AutoLens Phase 5 Tests — Bilingual Urdu/English AI Voiceover, Factual Grounding,
 * Synchronized 3D Camera Cues, WebVTT Captions & 3-Regeneration Quota (FR-VO-01 – FR-VO-04)
 */
process.env.JWT_SECRET = 'test-secret-key';
process.env.NODE_ENV = 'test';

const jwt = require('jsonwebtoken');
const request = require('supertest');

jest.mock('../db', () => ({
    query: jest.fn(),
    connect: jest.fn(),
}));

const pool = require('../db');
const app = require('../server');
const { buildGroundedVoiceoverScript, MAX_REGENERATIONS } = require('../services/voiceoverService');

const sellerToken = jwt.sign({ user: { id: 50, email: 'seller@autolens.pk', user_type: 'seller' } }, process.env.JWT_SECRET);

describe('Phase 5 — Grounded Bilingual Voiceover Script Builder', () => {
    const sampleVehicle = {
        id: 1,
        title: 'Daihatsu Rocky G Hybrid 2023',
        model_year: 2023,
        make: 'Daihatsu',
        model: 'Rocky',
        city: 'Lahore',
        asking_price: 6850000,
        mileage_km: 19400,
        transmission: 'cvt',
        fuel_type: 'hybrid',
        body_type: 'crossover',
        auction_grade: '4.5',
        verification_status: 'verified',
    };

    test('generates 30–45s grounded English & Urdu scripts with WebVTT and interior camera switch', () => {
        const en = buildGroundedVoiceoverScript({
            vehicle: sampleVehicle,
            hotspots: [{ hotspot_type: 'feature', title: '360° Camera' }, { hotspot_type: 'feature', title: 'Adaptive Cruise' }],
            defects: [],
            hasInterior: true,
            frameCount: 12,
            language: 'en',
        });
        expect(en.duration_sec).toBeGreaterThanOrEqual(30);
        expect(en.duration_sec).toBeLessThanOrEqual(45);
        expect(en.script_text).toContain('Daihatsu Rocky G Hybrid 2023');
        expect(en.script_text).toContain('19,400 kilometers');
        expect(en.script_text).toContain('4.5');
        expect(en.captions_vtt).toMatch(/^WEBVTT/);
        expect(en.camera_cues.some((c) => c.view_mode === 'interior')).toBe(true);

        const ur = buildGroundedVoiceoverScript({
            vehicle: sampleVehicle,
            hotspots: [{ hotspot_type: 'feature', title: 'Sunroof' }],
            defects: [{ id: 1, severity: 'minor' }],
            hasInterior: true,
            frameCount: 12,
            language: 'ur',
            priorities: ['verification', 'interior'],
        });
        expect(ur.language).toBe('ur');
        expect(ur.script_text).toContain('آٹولینز');
        expect(ur.script_text).toContain('4.5');
        expect(ur.camera_cues[0].section).toBe('verification');
        expect(ur.camera_cues[1].section).toBe('interior');
    });
});

describe('Phase 5 — Voiceover Regeneration API (/api/vehicles/:id/voiceover)', () => {
    let regenCount;

    beforeEach(() => {
        jest.clearAllMocks();
        regenCount = 0;

        pool.query.mockImplementation(async (sql, params = []) => {
            const q = String(sql);

            if (q.includes('FROM vehicles_3d WHERE id = $1 AND owner_user_id = $2')) {
                if (params[0] === 300 && params[1] === 50) return { rows: [{ id: 300, owner_user_id: 50 }] };
                return { rows: [] };
            }

            if (q.includes('SELECT * FROM vehicles_3d WHERE id = $1')) {
                return {
                    rows: [{
                        id: 300,
                        title: 'Toyota Yaris ATIV X 2024',
                        model_year: 2024,
                        make: 'Toyota',
                        model: 'Yaris',
                        city: 'Islamabad',
                        asking_price: 5450000,
                        mileage_km: 12000,
                        transmission: 'cvt',
                        fuel_type: 'petrol',
                        body_type: 'sedan',
                        verification_status: 'verified',
                    }],
                };
            }

            if (q.includes('MAX(regeneration_count)')) {
                return { rows: [{ max_regen: regenCount }] };
            }

            if (q.includes('INSERT INTO vehicle_voiceovers')) {
                if (params[1] === 'ur') regenCount += 1;
                return { rows: [{ language: params[1], script_text: params[2], duration_sec: params[6], regeneration_count: regenCount }] };
            }

            if (q.includes('FROM vehicle_spin_frames')) return { rows: [{ n: 12 }] };
            return { rows: [] };
        });
    });

    test('blocks free-text unverified script overrides with 400 FREE_TEXT_SCRIPT_NOT_ALLOWED (FR-VO-04)', async () => {
        const res = await request(app)
            .post('/api/vehicles/300/voiceover/regenerate')
            .set('Authorization', `Bearer ${sellerToken}`)
            .send({ custom_script: 'Doctor driven bumper to bumper genuine guarantee!' });
        expect(res.status).toBe(400);
        expect(res.body.code).toBe('FREE_TEXT_SCRIPT_NOT_ALLOWED');
    });

    test('enforces maximum 3 voiceover regenerations per listing (409 on 4th attempt)', async () => {
        for (let i = 1; i <= MAX_REGENERATIONS; i += 1) {
            const ok = await request(app)
                .post('/api/vehicles/300/voiceover/regenerate')
                .set('Authorization', `Bearer ${sellerToken}`)
                .send({ priorities: ['features', 'condition'] });
            expect(ok.status).toBe(200);
            expect(ok.body.regeneration_count).toBe(i);
            expect(ok.body.remaining_regenerations).toBe(MAX_REGENERATIONS - i);
        }

        const fourth = await request(app)
            .post('/api/vehicles/300/voiceover/regenerate')
            .set('Authorization', `Bearer ${sellerToken}`)
            .send({ priorities: ['exterior'] });
        expect(fourth.status).toBe(409);
        expect(fourth.body.code).toBe('VOICEOVER_REGEN_LIMIT_REACHED');
    });
});
