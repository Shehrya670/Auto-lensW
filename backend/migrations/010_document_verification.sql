-- ============================================================================
-- 010 — AutoLens Phase 6 (Module E): Private Document Vault, Direct JDM
--       Auction Chassis Lookup, Hybrid Provincial Excise OCR & QR Certificates
-- ============================================================================

CREATE TABLE IF NOT EXISTS vehicle_documents (
    id                   SERIAL PRIMARY KEY,
    vehicle_id           INTEGER     NOT NULL REFERENCES vehicles_3d(id) ON DELETE CASCADE,
    doc_type             VARCHAR(32) NOT NULL
                         CHECK (doc_type IN ('jdm_auction_sheet', 'excise_card', 'chassis_plate', 'unmasked_plate')),
    vault_storage_key    TEXT        NOT NULL,
    ocr_json             JSONB       NOT NULL DEFAULT '{}'::jsonb,
    ocr_confidence       NUMERIC(4,3),
    pii_redacted_summary JSONB       NOT NULL DEFAULT '{}'::jsonb,
    uploaded_by          INTEGER     REFERENCES users(id) ON DELETE SET NULL,
    created_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_vehicle_documents_vehicle
    ON vehicle_documents(vehicle_id, doc_type);

CREATE TABLE IF NOT EXISTS jdm_auction_checks (
    id                  SERIAL PRIMARY KEY,
    vehicle_id          INTEGER     REFERENCES vehicles_3d(id) ON DELETE CASCADE,
    chassis_number      VARCHAR(40) NOT NULL,
    auction_house       VARCHAR(40),
    lot_number          VARCHAR(32),
    auction_date        DATE,
    overall_grade       VARCHAR(10),
    interior_grade      VARCHAR(10),
    auction_mileage_km  INTEGER,
    paper_claimed_grade VARCHAR(10),
    decoded_symbols     JSONB       NOT NULL DEFAULT '[]'::jsonb,
    remarks_en          TEXT,
    remarks_ur          TEXT,
    tampering_flags     JSONB       NOT NULL DEFAULT '[]'::jsonb,
    source              VARCHAR(40) NOT NULL DEFAULT 'jdm_master_feed',
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_jdm_auction_checks_chassis
    ON jdm_auction_checks(UPPER(chassis_number));
CREATE INDEX IF NOT EXISTS idx_jdm_auction_checks_vehicle
    ON jdm_auction_checks(vehicle_id) WHERE vehicle_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS excise_verifications (
    id                  SERIAL PRIMARY KEY,
    vehicle_id          INTEGER     NOT NULL UNIQUE REFERENCES vehicles_3d(id) ON DELETE CASCADE,
    province            VARCHAR(16) NOT NULL CHECK (province IN ('ict', 'punjab', 'sindh', 'kp')),
    registration_number VARCHAR(32) NOT NULL,
    registration_date   DATE,
    extracted_chassis   VARCHAR(40),
    extracted_engine    VARCHAR(40),
    token_tax_status    VARCHAR(24) NOT NULL DEFAULT 'unknown'
                        CHECK (token_tax_status IN ('paid', 'due', 'exempt', 'unknown')),
    mtmis_status        VARCHAR(24) NOT NULL DEFAULT 'ocr_only'
                        CHECK (mtmis_status IN ('mtmis_confirmed', 'ocr_only', 'pending_check', 'mismatch')),
    mtmis_notes         TEXT,
    verified_at         TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS verification_certificates (
    id               SERIAL PRIMARY KEY,
    vehicle_id       INTEGER     NOT NULL UNIQUE REFERENCES vehicles_3d(id) ON DELETE CASCADE,
    certificate_code VARCHAR(32) NOT NULL UNIQUE,
    overall_status   VARCHAR(24) NOT NULL
                     CHECK (overall_status IN ('verified', 'partially_verified', 'under_review', 'flagged')),
    checks_breakdown JSONB       NOT NULL DEFAULT '{}'::jsonb,
    issued_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_excise_verifications_updated_at ON excise_verifications;
CREATE TRIGGER trg_excise_verifications_updated_at BEFORE UPDATE ON excise_verifications
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS trg_verification_certificates_updated_at ON verification_certificates;
CREATE TRIGGER trg_verification_certificates_updated_at BEFORE UPDATE ON verification_certificates
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
