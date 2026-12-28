/**
 * AutoLens Phase 4 Tests — Automated CV Condition Mapping, Multi-Frame Deduplication,
 * Trim Classifier Mismatch Gating & Tamper-Proof Defect Controls (FR-CV-01 – FR-CV-04)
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
const {
    deduplicateDefects,
    evaluateTrimClassification,
    runConditionAndTrimAnalysis,
} = require('../services/cvService');

const sellerToken = jwt.sign({ user: { id: 40, email: 'seller@autolens.pk', user_type: 'seller' } }, process.env.JWT_SECRET);
const adminToken = jwt.sign({ user: { id: 1, email: 'admin@autolens.pk', user_type: 'admin' } }, process.env.JWT_SECRET);

describe('Phase 4 — CV Deduplication & Trim Classifier (pure logic)', () => {
    test('deduplicates overlapping detections of the same panel defect across adjacent angles', () => {
        const raw = [
            { panel_zone: 'front_bumper', defect_type: 'scuff', severity: 'minor', frame_index: 0, frame_angle: 0, x_pct: 40, y_pct: 65, confidence: 0.74 },
            { panel_zone: 'front_bumper', defect_type: 'scuff', severity: 'moderate', frame_index: 1, frame_angle: 30, x_pct: 42, y_pct: 64, confidence: 0.89, crop_url: 'https://cdn.autolens.pk/crop1.jpg' },
            { panel_zone: 'front_bumper', defect_type: 'scuff', severity: 'minor', frame_index: 11, frame_angle: 330, x_pct: 38, y_pct: 66, confidence: 0.66 },
            { panel_zone: 'rear_right_door', defect_type: 'dent', severity: 'major', frame_index: 5, frame_angle: 150, x_pct: 55, y_pct: 52, confidence: 0.93 },
            { panel_zone: 'hood', defect_type: 'scratch', severity: 'minor', frame_index: 0, frame_angle: 0, confidence: 0.25 }, // below threshold
        ];

        const deduped = deduplicateDefects(raw);
        expect(deduped).toHaveLength(2);
        // Sorted by severity desc -> major dent first, then merged moderate bumper scuff
        expect(deduped[0]).toMatchObject({ panel_zone: 'rear_right_door', defect_type: 'dent', severity: 'major' });
        expect(deduped[1]).toMatchObject({
            panel_zone: 'front_bumper',
            defect_type: 'scuff',
            severity: 'moderate',
            confidence: 0.89,
            occurrences: 3,
            crop_url: 'https://cdn.autolens.pk/crop1.jpg',
        });
    });

    test('flags Pakistani/JDM sub-variant mismatch (Yaris ATIV X vs GLI) and confirms matching trims', () => {
        const mismatch = evaluateTrimClassification({
            make: 'Toyota',
            model: 'Yaris',
            variantName: 'ATIV X 1.5 CVT',
            externalPrediction: { predicted_variant: 'Toyota Yaris GLI 1.3', confidence: 0.88 },
        });
        expect(mismatch.status).toBe('mismatch');
        expect(mismatch.mismatch_reason).toMatch(/ATIV X/i);

        const ok = evaluateTrimClassification({
            make: 'Daihatsu',
            model: 'Rocky',
            variantName: 'G Hybrid',
            externalPrediction: { predicted_variant: 'Daihatsu Rocky G Hybrid', confidence: 0.94 },
        });
        expect(ok.status).toBe('confirmed');
    });
});

describe('Phase 4 — Tamper-Proof Condition Endpoints (/api/vehicles/:id/defects)', () => {
    let defects;
    let disputes;

    beforeEach(() => {
        jest.clearAllMocks();
        defects = [
            {
                id: 77,
                vehicle_id: 200,
                panel_zone: 'front_bumper',
                defect_type: 'scuff',
                severity: 'minor',
                frame_index: 1,
                frame_angle: 30,
                x_pct: 45,
                y_pct: 70,
                confidence: 0.88,
                seller_note: null,
                is_dismissed: false,
            },
        ];
        disputes = [];

        pool.query.mockImplementation(async (sql, params = []) => {
            const q = String(sql);

            if (q.includes('FROM vehicles_3d WHERE id = $1 AND owner_user_id = $2')) {
                if (params[0] === 200 && params[1] === 40) {
                    return { rows: [{ id: 200, owner_user_id: 40, cv_predicted_variant: 'Toyota Corolla Altis X', cv_trim_confidence: 0.92, trim_verification_status: 'confirmed' }] };
                }
                return { rows: [] };
            }

            if (q.includes('FROM vehicles_3d WHERE id = $1')) {
                return { rows: [{ id: 200, make: 'Toyota', model: 'Yaris', variant_name: 'ATIV X', model_year: 2023, verification_status: 'verified' }] };
            }

            if (q.includes('FROM vehicle_spin_frames')) {
                return { rows: [{ frame_index: 0, angle_deg: 0, preview_url: 'https://cdn.autolens.pk/0.jpg' }] };
            }

            if (q.includes('FROM vehicle_defects d') && q.includes('WHERE d.vehicle_id = $1')) {
                return { rows: defects.filter((d) => !d.is_dismissed) };
            }

            if (q.includes('SELECT id FROM vehicle_defects WHERE id = $1 AND vehicle_id = $2')) {
                const hit = defects.find((d) => d.id === params[0] && d.vehicle_id === params[1] && !d.is_dismissed);
                return { rows: hit ? [hit] : [] };
            }

            if (q.includes('UPDATE vehicle_defects') && q.includes('SET seller_note = $1')) {
                const hit = defects.find((d) => d.id === params[1] && d.vehicle_id === params[2]);
                if (!hit) return { rows: [] };
                hit.seller_note = params[0];
                return { rows: [hit] };
            }

            if (q.includes('UPDATE vehicle_defects SET is_dismissed = true')) {
                const hit = defects.find((d) => d.id === params[0] && d.vehicle_id === params[1]);
                if (!hit) return { rows: [] };
                hit.is_dismissed = true;
                return { rows: [{ id: hit.id }] };
            }

            if (q.includes("FROM defect_disputes WHERE defect_id = $1 AND status = 'open'")) {
                const open = disputes.find((x) => x.defect_id === params[0] && x.status === 'open');
                return { rows: open ? [open] : [] };
            }

            if (q.includes('INSERT INTO defect_disputes')) {
                const row = { id: disputes.length + 1, defect_id: params[0], vehicle_id: params[1], seller_user_id: params[2], reason: params[3], status: 'open' };
                disputes.push(row);
                return { rows: [row] };
            }

            return { rows: [] };
        });
    });

    test('blocks sellers from deleting AI-detected defects with 403 TAMPER_PROOF_DEFECT (FR-CV-04)', async () => {
        const res = await request(app)
            .delete('/api/vehicles/200/defects/77')
            .set('Authorization', `Bearer ${sellerToken}`);

        expect(res.status).toBe(403);
        expect(res.body.code).toBe('TAMPER_PROOF_DEFECT');
        expect(defects[0].is_dismissed).toBe(false);
    });

    test('allows seller to attach Seller Note and submit one open false-positive Dispute', async () => {
        const noteRes = await request(app)
            .put('/api/vehicles/200/defects/77/note')
            .set('Authorization', `Bearer ${sellerToken}`)
            .send({ seller_note: 'Light parking rub polished cleanly at authorized workshop.' });
        expect(noteRes.status).toBe(200);
        expect(noteRes.body.defect.seller_note).toMatch(/authorized workshop/i);

        const d1 = await request(app)
            .post('/api/vehicles/200/defects/77/dispute')
            .set('Authorization', `Bearer ${sellerToken}`)
            .send({ reason: 'This is a reflection from overhead showroom lights, not a bumper scuff.' });
        expect(d1.status).toBe(201);
        expect(d1.body.dispute.status).toBe('open');

        // Duplicate open dispute blocked with 409
        const d2 = await request(app)
            .post('/api/vehicles/200/defects/77/dispute')
            .set('Authorization', `Bearer ${sellerToken}`)
            .send({ reason: 'Submitting another duplicate dispute for the same defect.' });
        expect(d2.status).toBe(409);
    });

    test('allows admin to dismiss a verified false positive and withholds badge on trim mismatch', async () => {
        const adminRes = await request(app)
            .delete('/api/vehicles/200/defects/77')
            .set('Authorization', `Bearer ${adminToken}`);
        expect(adminRes.status).toBe(200);
        expect(defects[0].is_dismissed).toBe(true);

        const cvRes = await runConditionAndTrimAnalysis(200, {
            mockResult: {
                defects: [{ panel_zone: 'hood', defect_type: 'dent', severity: 'minor', frame_index: 0, frame_angle: 0, confidence: 0.82 }],
                trim: { predicted_variant: 'Toyota Yaris GLI', confidence: 0.91 },
            },
        });
        expect(cvRes.defects_detected).toBe(1);
        expect(cvRes.trim_verification.status).toBe('mismatch');
        // Ensure UPDATE vehicles_3d received withholdBadge = true
        const updateCall = pool.query.mock.calls.find(([sql]) => String(sql).includes('trim_verification_status = $3'));
        expect(updateCall[1][3]).toBe(true);
    });
});
