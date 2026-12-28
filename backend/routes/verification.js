/**
 * AutoLens Module E Verification Routes:
 *   POST /api/verify/jdm-chassis                 Direct JDM chassis lookup (public/authenticated)
 *   POST /api/vehicles/:id/documents/verify      Upload private vault doc metadata, run Excise OCR + JDM + Anti-Fraud
 *   GET  /api/vehicles/:id/documents             Owner sees redacted metadata only; raw vault access strictly 403 for non-admin
 *   GET  /api/showroom/:slug/certificate         Public tamper-proof JSON certificate (PII-redacted)
 *   GET  /api/showroom/:slug/certificate.pdf     Single-page printable PDF with QR verification code
 */
const express = require('express');
const { body, param } = require('express-validator');
const pool = require('../db');
const { authMiddleware } = require('../middleware/auth');
const { audit } = require('../middleware/dealer');
const { validate } = require('../middleware/validate');
const {
    redactPii,
    lookupJdmChassis,
    evaluateExciseOcr,
    runCrossShotAntiFraud,
    buildCertificateCode,
    buildPublicCertificate,
    generateCertificatePdfBuffer,
} = require('../services/verificationService');
const { generateWindshieldQrPdfBuffer } = require('../services/qrPdfService');
const { getClientBaseUrl } = require('../services/emailService');

const verifyRouter = express.Router();
const vehicleDocsRouter = express.Router();
const showroomCertRouter = express.Router();

// ── Public / Buyer-Accessible Direct JDM Chassis Master Lookup (FR-DOC-07, UC-15) ──
verifyRouter.post(
    '/jdm-chassis',
    [
        body('chassis_number').isString().trim().isLength({ min: 6, max: 40 }).withMessage('Chassis number is required'),
        body('listing_mileage_km').optional({ values: 'null' }).isInt({ min: 0, max: 2_000_000 }).toInt(),
        body('paper_claimed_grade').optional({ values: 'falsy' }).isString().trim().isLength({ max: 10 }),
    ],
    validate,
    async (req, res) => {
        try {
            const report = await lookupJdmChassis({
                chassisNumber: req.valid.chassis_number,
                listingMileageKm: req.valid.listing_mileage_km ?? null,
                paperClaimedGrade: req.valid.paper_claimed_grade || null,
            });
            return res.json({ success: true, report });
        } catch (err) {
            return res.status(err.status || 400).json({
                success: false,
                code: err.code || 'CHASSIS_LOOKUP_ERROR',
                error: err.message,
            });
        }
    }
);

// ── Authenticated Vehicle Document Vault & Verification Submission ────────────
vehicleDocsRouter.use(authMiddleware);

vehicleDocsRouter.post(
    '/:id/documents/verify',
    [
        param('id').isInt({ min: 1 }).toInt(),
        body('chassis_number').optional({ values: 'falsy' }).isString().trim().isLength({ min: 6, max: 40 }),
        body('paper_claimed_grade').optional({ values: 'falsy' }).isString().trim().isLength({ max: 10 }),
        body('excise').optional().isObject(),
        body('documents').optional().isArray({ max: 10 }),
        body('detected_frame_color').optional({ values: 'falsy' }).isString().trim(),
        body('detected_frame_plate').optional({ values: 'falsy' }).isString().trim(),
    ],
    validate,
    async (req, res) => {
        const vRes = await pool.query(
            'SELECT * FROM vehicles_3d WHERE id = $1 AND owner_user_id = $2',
            [req.valid.id, req.user.id]
        );
        if (!vRes.rows.length) {
            return res.status(404).json({ success: false, error: 'Vehicle not found' });
        }
        const vehicle = vRes.rows[0];

        // 1. Vault uploaded private documents with PII-redacted public summaries
        const docs = req.valid.documents || [];
        for (const doc of docs) {
            if (!doc.doc_type || !doc.vault_storage_key) continue;
            await pool.query(
                `INSERT INTO vehicle_documents
                    (vehicle_id, doc_type, vault_storage_key, ocr_json, ocr_confidence, pii_redacted_summary, uploaded_by)
                 VALUES ($1, $2, $3, $4::jsonb, $5, $6::jsonb, $7)`,
                [
                    vehicle.id,
                    doc.doc_type,
                    doc.vault_storage_key,
                    JSON.stringify(doc.ocr_json || {}),
                    doc.ocr_confidence ?? 0.9,
                    JSON.stringify(redactPii(doc.ocr_json || {})),
                    req.user.id,
                ]
            );
        }

        // 2. Direct JDM Chassis Lookup (if chassis supplied)
        let jdmReport = null;
        if (req.valid.chassis_number) {
            try {
                jdmReport = await lookupJdmChassis({
                    chassisNumber: req.valid.chassis_number,
                    listingMileageKm: vehicle.mileage_km,
                    paperClaimedGrade: req.valid.paper_claimed_grade || null,
                    vehicleId: vehicle.id,
                });
            } catch (err) {
                return res.status(err.status || 400).json({ success: false, code: err.code, error: err.message });
            }
        }

        // 3. Hybrid Provincial Excise OCR (if supplied)
        let exciseReport = null;
        if (req.valid.excise && req.valid.excise.registration_number) {
            exciseReport = evaluateExciseOcr({
                province: req.valid.excise.province || 'ict',
                registrationNumber: req.valid.excise.registration_number,
                registrationDate: req.valid.excise.registration_date || null,
                extractedChassis: req.valid.excise.extracted_chassis || null,
                extractedEngine: req.valid.excise.extracted_engine || null,
                expectedChassis: req.valid.chassis_number || null,
                tokenTaxStatus: req.valid.excise.token_tax_status || 'unknown',
                mtmisConfirmed: false,
            });

            await pool.query(
                `INSERT INTO excise_verifications
                    (vehicle_id, province, registration_number, registration_date, extracted_chassis,
                     extracted_engine, token_tax_status, mtmis_status, mtmis_notes)
                 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
                 ON CONFLICT (vehicle_id) DO UPDATE
                   SET province = EXCLUDED.province,
                       registration_number = EXCLUDED.registration_number,
                       registration_date = EXCLUDED.registration_date,
                       extracted_chassis = EXCLUDED.extracted_chassis,
                       extracted_engine = EXCLUDED.extracted_engine,
                       token_tax_status = EXCLUDED.token_tax_status,
                       mtmis_status = EXCLUDED.mtmis_status,
                       mtmis_notes = EXCLUDED.mtmis_notes`,
                [
                    vehicle.id,
                    exciseReport.province,
                    exciseReport.registration_number,
                    exciseReport.registration_date,
                    exciseReport.extracted_chassis,
                    exciseReport.extracted_engine,
                    exciseReport.token_tax_status,
                    exciseReport.mtmis_status,
                    exciseReport.mtmis_notes,
                ]
            );
        }

        // 4. Cross-Shot Identity & Duplicate Chassis Anti-Fraud (FR-DOC-06)
        const antiFraudFlags = await runCrossShotAntiFraud({
            vehicleId: vehicle.id,
            ownerUserId: req.user.id,
            listedColor: vehicle.exterior_color,
            detectedFrameColor: req.valid.detected_frame_color || null,
            listedPlate: exciseReport?.registration_number || null,
            detectedFramePlate: req.valid.detected_frame_plate || null,
            chassisNumber: req.valid.chassis_number || null,
        });

        const allFlags = [...(jdmReport?.tampering_flags || []), ...antiFraudFlags];
        const hasCriticalFlag =
            allFlags.some((f) => f.severity === 'critical') || exciseReport?.mtmis_status === 'mismatch';

        let overallStatus = 'partially_verified';
        if (hasCriticalFlag) overallStatus = 'flagged';
        else if (jdmReport && !jdmReport.is_flagged && (!exciseReport || exciseReport.mtmis_status === 'mtmis_confirmed')) {
            overallStatus = 'verified';
        } else if (exciseReport?.mtmis_status === 'pending_check') {
            overallStatus = 'under_review';
        }

        const certCode = buildCertificateCode(vehicle.id);
        const breakdown = redactPii({
            jdm_status: jdmReport ? (jdmReport.is_flagged ? 'flagged' : 'verified') : 'not_applicable',
            jdm_grade: jdmReport?.overall_grade || null,
            excise_mtmis_status: exciseReport?.mtmis_status || 'not_submitted',
            anti_fraud_flags_count: allFlags.length,
        });

        await pool.query(
            `INSERT INTO verification_certificates (vehicle_id, certificate_code, overall_status, checks_breakdown)
             VALUES ($1, $2, $3, $4::jsonb)
             ON CONFLICT (vehicle_id) DO UPDATE
               SET overall_status = EXCLUDED.overall_status,
                   checks_breakdown = EXCLUDED.checks_breakdown`,
            [vehicle.id, certCode, overallStatus, JSON.stringify(breakdown)]
        );

        await pool.query(
            `UPDATE vehicles_3d
             SET verification_status = $1,
                 auction_grade = COALESCE($2, auction_grade),
                 verification_summary = verification_summary || $3::jsonb
             WHERE id = $4`,
            [overallStatus, jdmReport?.overall_grade || null, JSON.stringify(breakdown), vehicle.id]
        );

        await audit(req.user.id, 'verification.documents_processed', 'vehicle_3d', vehicle.id, {
            overall_status: overallStatus,
            flags: allFlags.map((f) => f.code),
        });

        return res.json({
            success: true,
            certificate_code: certCode,
            overall_status: overallStatus,
            jdm: jdmReport,
            excise: exciseReport,
            anti_fraud_flags: antiFraudFlags,
            checks_breakdown: breakdown,
        });
    }
);

// Raw private vault document access guard (FR-DOC-05)
vehicleDocsRouter.get(
    '/:id/documents',
    [param('id').isInt({ min: 1 }).toInt()],
    validate,
    async (req, res) => {
        if (req.query.raw === 'true' && req.user.user_type !== 'admin') {
            return res.status(403).json({
                success: false,
                code: 'VAULT_ADMIN_ONLY',
                error: 'Raw private verification documents can only be accessed by authorized Platform Admins via signed expiring URLs.',
            });
        }
        const vRes = await pool.query(
            req.user.user_type === 'admin'
                ? 'SELECT id FROM vehicles_3d WHERE id = $1'
                : 'SELECT id FROM vehicles_3d WHERE id = $1 AND owner_user_id = $2',
            req.user.user_type === 'admin' ? [req.valid.id] : [req.valid.id, req.user.id]
        );
        if (!vRes.rows.length) {
            return res.status(404).json({ success: false, error: 'Vehicle not found' });
        }
        const { rows } = await pool.query(
            `SELECT id, doc_type, ocr_confidence, pii_redacted_summary, created_at
             FROM vehicle_documents
             WHERE vehicle_id = $1
             ORDER BY created_at DESC`,
            [req.valid.id]
        );
        // Never expose vault_storage_key or unredacted ocr_json here
        return res.json({ success: true, documents: rows.map((r) => redactPii(r)) });
    }
);

// ── Gated Verification Certificate JSON & Printable PDF/QR (v2.0 Auth Rule) ───
// Note: attach authMiddleware per-route (NOT router.use) so public /api/showroom/:slug/og is never shadowed.
showroomCertRouter.get(
    '/:slug/certificate',
    authMiddleware,
    [param('slug').isString().trim().matches(/^[a-z0-9-]+$/)],
    validate,
    async (req, res) => {
        const cert = await buildPublicCertificate(req.valid.slug);
        if (!cert) return res.status(404).json({ success: false, error: 'Verification certificate not found' });
        return res.json({ success: true, certificate: cert });
    }
);

showroomCertRouter.get(
    '/:slug/certificate.pdf',
    authMiddleware,
    [param('slug').isString().trim().matches(/^[a-z0-9-]+$/)],
    validate,
    async (req, res) => {
        const cert = await buildPublicCertificate(req.valid.slug);
        if (!cert) return res.status(404).json({ success: false, error: 'Verification certificate not found' });
        const pdfBuf = generateCertificatePdfBuffer(cert);
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `inline; filename="AutoLens-Certificate-${cert.certificate_code}.pdf"`);
        return res.status(200).send(pdfBuf);
    }
);

showroomCertRouter.get(
    '/:slug/windshield-qr.pdf',
    authMiddleware,
    [param('slug').isString().trim().matches(/^[a-z0-9-]+$/)],
    validate,
    async (req, res) => {
        const { rows } = await pool.query(
            `SELECT id, slug, title, model_year, city, asking_price, mileage_km, auction_grade, verification_status
             FROM vehicles_3d
             WHERE slug = $1 AND status IN ('published', 'reserved', 'sold')`,
            [req.valid.slug]
        );
        if (!rows.length) return res.status(404).json({ success: false, error: 'Showroom not found' });
        const vehicle = rows[0];
        const showroomUrl = `${getClientBaseUrl()}/car/${vehicle.slug}?src=direct`;
        const pdfBuf = generateWindshieldQrPdfBuffer({ vehicle, showroomUrl });
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `inline; filename="AutoLens-Windshield-QR-${vehicle.slug}.pdf"`);
        return res.status(200).send(pdfBuf);
    }
);

module.exports = { verifyRouter, vehicleDocsRouter, showroomCertRouter };
