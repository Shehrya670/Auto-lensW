/**
 * AutoLens Phase 6 Tests — JDM Symbol Decoder, Odometer Rollback & Forged Grade Detection,
 * PII Redaction, Raw Document Vault 403, Hybrid MTMIS, Cross-Shot Anti-Fraud & PDF/QR Cert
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
const { decodeJdmSymbols, detectJdmTampering } = require('../services/jdmDecoder');
const {
    redactPii,
    createSignedVaultUrl,
    evaluateExciseOcr,
    runCrossShotAntiFraud,
    generateCertificatePdfBuffer,
} = require('../services/verificationService');

const sellerToken = jwt.sign({ user: { id: 60, email: 'seller@autolens.pk', user_type: 'seller' } }, process.env.JWT_SECRET);

describe('Phase 6 — Pure JDM Decoder, PII Redaction, Excise OCR & Signed Vault', () => {
    test('decodes Japanese auction symbols into English & Urdu', () => {
        const decoded = decodeJdmSymbols([
            { code: 'A2', panel: 'front_bumper' },
            { code: 'XX', panel: 'hood' },
            { code: 'W3', panel: 'left_fender' },
        ]);
        expect(decoded).toHaveLength(3);
        expect(decoded[0]).toMatchObject({ code: 'A2', panel: 'front_bumper', severity: 'moderate' });
        expect(decoded[1].en).toMatch(/replaced/i);
        expect(decoded[1].ur).toContain('تبدیل');
        expect(decoded[2].severity).toBe('major');
    });

    test('flags odometer rollback, forged paper auction grade (R -> 4.5), and accident history', () => {
        const flags = detectJdmTampering({
            auctionRecord: { overall_grade: 'R', auction_mileage_km: 120000, remarks_en: 'Core support replaced' },
            listingMileageKm: 42000,
            paperClaimedGrade: '4.5',
        });
        expect(flags.map((f) => f.code)).toEqual(
            expect.arrayContaining(['ODOMETER_ROLLBACK', 'FORGED_AUCTION_GRADE', 'ACCIDENT_OR_FLOOD_HISTORY'])
        );
    });

    test('strips CNIC numbers, residential addresses & private vault keys (FR-DOC-05)', () => {
        const cleaned = redactPii({
            owner_cnic: '61101-1234567-9',
            residential_address: 'House 12, Street 4, F-7/2 Islamabad',
            vault_storage_key: 'private/docs/secret.jpg',
            note: 'Buyer CNIC 35202-7654321-1 verified',
            registration_number: 'ICT-992',
        });
        expect(cleaned.owner_cnic).toBeUndefined();
        expect(cleaned.residential_address).toBeUndefined();
        expect(cleaned.vault_storage_key).toBeUndefined();
        expect(cleaned.note).toBe('Buyer CNIC [REDACTED-CNIC] verified');
        expect(cleaned.registration_number).toBe('ICT-992');
    });

    test('enforces <= 10 minute expiry on admin signed vault URLs', () => {
        const signed = createSignedVaultUrl('vault/excise/123.jpg', { ttlSeconds: 99999 });
        expect(signed.ttl_seconds).toBe(600);
        expect(signed.signed_url).toContain('sig=');
    });

    test('evaluates hybrid Punjab/ICT Excise OCR honestly when registration_date is missing or chassis mismatches', () => {
        const pending = evaluateExciseOcr({ province: 'punjab', registrationNumber: 'LEA-24-111' });
        expect(pending.mtmis_status).toBe('pending_check');

        const ocrOnly = evaluateExciseOcr({ province: 'punjab', registrationNumber: 'LEA-24-111', registrationDate: '2024-03-10' });
        expect(ocrOnly.mtmis_status).toBe('ocr_only');

        const mismatch = evaluateExciseOcr({
            province: 'ict',
            registrationNumber: 'ICT-2024',
            registrationDate: '2024-02-01',
            extractedChassis: 'NZE161-1111111',
            expectedChassis: 'NZE161-9999999',
        });
        expect(mismatch.mtmis_status).toBe('mismatch');
    });

    test('generates a valid single-page PDF 1.4 certificate with QR vector graphics', () => {
        const buf = generateCertificatePdfBuffer({
            certificate_code: 'AL-00042-ABCD1234',
            overall_status: 'verified',
            vehicle: { slug: 'demo-car', title: 'Daihatsu Rocky G 2023', model_year: 2023, city: 'Lahore', mileage_km: 19400 },
            jdm: { overall_grade: '4.5', auction_house: 'TAA Yokohama', auction_mileage_km: 19000 },
            excise: { province: 'punjab', registration_number: 'LEH-23-88', mtmis_status: 'ocr_only' },
            flags: [],
        });
        const str = buf.toString('utf8');
        expect(str.startsWith('%PDF-1.4')).toBe(true);
        expect(str).toContain('AL-00042-ABCD1234');
        expect(str.trim().endsWith('%%EOF')).toBe(true);
    });
});

describe('Phase 6 — Verification Endpoints (/api/verify, /api/vehicles/:id/documents, /api/showroom/:slug/certificate)', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        delete process.env.JDM_AUCTION_API_URL;

        pool.query.mockImplementation(async (sql, params = []) => {
            const q = String(sql);

            if (q.includes('FROM vehicles_3d') && q.includes('WHERE slug = $1')) {
                if (params[0] === 'demo-rocky-2023') {
                    return {
                        rows: [{
                            id: 88,
                            slug: 'demo-rocky-2023',
                            title: 'Daihatsu Rocky G Hybrid 2023',
                            make: 'Daihatsu',
                            model: 'Rocky',
                            variant_name: 'G Hybrid',
                            model_year: 2023,
                            city: 'Lahore',
                            mileage_km: 19400,
                            auction_grade: '4.5',
                            verification_status: 'verified',
                            verification_summary: { owner_cnic: '35202-1111111-1', jdm: 'verified' },
                            trim_verification_status: 'confirmed',
                        }],
                    };
                }
                return { rows: [] };
            }

            if (q.includes('FROM jdm_auction_checks j') && q.includes('JOIN vehicles_3d v')) {
                return { rows: [{ id: 999, slug: 'other-user-car', owner_user_id: 777 }] };
            }

            return { rows: [] };
        });
    });

    test('POST /api/verify/jdm-chassis detects rollback & forged grade on fraudulent test chassis', async () => {
        const res = await request(app)
            .post('/api/verify/jdm-chassis')
            .send({ chassis_number: 'NZE161-999999', listing_mileage_km: 35000, paper_claimed_grade: '4.5' });

        expect(res.status).toBe(200);
        expect(res.body.report.is_flagged).toBe(true);
        expect(res.body.report.tampering_flags.map((f) => f.code)).toEqual(
            expect.arrayContaining(['ODOMETER_ROLLBACK', 'FORGED_AUCTION_GRADE'])
        );
    });

    test('blocks raw vault document access for non-admins with 403 VAULT_ADMIN_ONLY', async () => {
        const res = await request(app)
            .get('/api/vehicles/88/documents?raw=true')
            .set('Authorization', `Bearer ${sellerToken}`);

        expect(res.status).toBe(403);
        expect(res.body.code).toBe('VAULT_ADMIN_ONLY');
    });

    test('detects cross-shot color/plate mismatch and duplicate active chassis across accounts', async () => {
        const flags = await runCrossShotAntiFraud({
            vehicleId: 88,
            ownerUserId: 60,
            listedColor: 'Pearl White',
            detectedFrameColor: 'Silver Metallic',
            listedPlate: 'ICT-101',
            detectedFramePlate: 'LEA-999',
            chassisNumber: 'NZE161-7123456',
        });
        expect(flags.map((f) => f.code)).toEqual(
            expect.arrayContaining(['CROSS_SHOT_COLOR_MISMATCH', 'CROSS_SHOT_PLATE_MISMATCH', 'DUPLICATE_ACTIVE_CHASSIS'])
        );
    });

    test('serves PII-redacted JSON & PDF certificate with JWT (401 when logged out)', async () => {
        expect((await request(app).get('/api/showroom/demo-rocky-2023/certificate')).status).toBe(401);

        const jsonRes = await request(app)
            .get('/api/showroom/demo-rocky-2023/certificate')
            .set('Authorization', `Bearer ${sellerToken}`);
        expect(jsonRes.status).toBe(200);
        expect(jsonRes.body.certificate.certificate_code).toMatch(/^AL-00088-/);
        expect(jsonRes.body.certificate.checks_breakdown.owner_cnic).toBeUndefined();

        const pdfRes = await request(app)
            .get('/api/showroom/demo-rocky-2023/certificate.pdf')
            .set('Authorization', `Bearer ${sellerToken}`);
        expect(pdfRes.status).toBe(200);
        expect(pdfRes.headers['content-type']).toMatch(/application\/pdf/i);
        expect(pdfRes.body.toString('utf8').startsWith('%PDF-1.4')).toBe(true);
    });
});
