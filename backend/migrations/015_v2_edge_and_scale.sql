-- ============================================================================
-- 015 — AutoLens v2.0 Wave C ([EDGE]) & Wave E ([SCALE] Stubs):
--       Vehicle History Timeline, 200-pt Inspection & Paint Gauge,
--       Hybrid Battery SOH, Engine Audio, pHash Stolen-Photo Guard,
--       Post-Publish Audit Trail, Escrow & C2B Reverse Auction Stubs
-- ============================================================================

ALTER TABLE vehicles_3d
    ADD COLUMN IF NOT EXISTS engine_audio_url    TEXT,
    ADD COLUMN IF NOT EXISTS underbody_photo_url TEXT,
    ADD COLUMN IF NOT EXISTS usage_declaration   VARCHAR(30)  NOT NULL DEFAULT 'personal_family'
        CHECK (usage_declaration IN ('personal_family', 'corporate_leased', 'ride_hailing', 'showroom_import')),
    ADD COLUMN IF NOT EXISTS owner_count         SMALLINT     CHECK (owner_count IS NULL OR owner_count BETWEEN 1 AND 20),
    ADD COLUMN IF NOT EXISTS inspection_score    NUMERIC(3,1) CHECK (inspection_score IS NULL OR inspection_score BETWEEN 0 AND 10),
    ADD COLUMN IF NOT EXISTS paint_map_json      JSONB        NOT NULL DEFAULT '{}'::jsonb,
    ADD COLUMN IF NOT EXISTS hybrid_soh_pct      SMALLINT     CHECK (hybrid_soh_pct IS NULL OR hybrid_soh_pct BETWEEN 0 AND 100),
    ADD COLUMN IF NOT EXISTS obd_notes           VARCHAR(500);

-- ── Chronological Vehicle Life History Timeline (CARFAX / carVertical) ──────
CREATE TABLE IF NOT EXISTS vehicle_history_events (
    id          SERIAL PRIMARY KEY,
    vehicle_id  INTEGER      NOT NULL REFERENCES vehicles_3d(id) ON DELETE CASCADE,
    event_date  DATE,
    event_type  VARCHAR(40)  NOT NULL
                CHECK (event_type IN ('manufacture', 'jdm_auction', 'import_clearance', 'excise_registration', 'token_tax', 'autolens_scan', 'inspection', 'maintenance', 'price_change', 'ownership_change', 'fraud_flag')),
    mileage_km  INTEGER      CHECK (mileage_km IS NULL OR mileage_km >= 0),
    title       VARCHAR(160) NOT NULL,
    details     TEXT,
    source_type VARCHAR(24)  NOT NULL DEFAULT 'verified_system'
                CHECK (source_type IN ('verified_system', 'admin_verified', 'owner_uploaded')),
    is_alert    BOOLEAN      NOT NULL DEFAULT false,
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_vehicle_history_vehicle ON vehicle_history_events(vehicle_id, event_date ASC, created_at ASC);

-- ── Owner Maintenance & Service Receipts ────────────────────────────────────
CREATE TABLE IF NOT EXISTS vehicle_maintenance_logs (
    id           SERIAL PRIMARY KEY,
    vehicle_id   INTEGER      NOT NULL REFERENCES vehicles_3d(id) ON DELETE CASCADE,
    user_id      INTEGER      REFERENCES users(id) ON DELETE SET NULL,
    service_date DATE         NOT NULL,
    mileage_km   INTEGER      CHECK (mileage_km IS NULL OR mileage_km >= 0),
    category     VARCHAR(40)  NOT NULL,
    notes        VARCHAR(400),
    receipt_url  TEXT,
    verified     BOOLEAN      NOT NULL DEFAULT false,
    created_at   TIMESTAMPTZ  NOT NULL DEFAULT now()
);

-- ── 200-Point Physical Inspection Reports (PakWheels / Carsome / UVeye) ─────
CREATE TABLE IF NOT EXISTS inspection_reports (
    id                 SERIAL PRIMARY KEY,
    vehicle_id         INTEGER      NOT NULL REFERENCES vehicles_3d(id) ON DELETE CASCADE,
    inspector_user_id  INTEGER      REFERENCES users(id) ON DELETE SET NULL,
    overall_score      NUMERIC(3,1) NOT NULL CHECK (overall_score BETWEEN 0 AND 10),
    categories_json    JSONB        NOT NULL DEFAULT '{}'::jsonb,
    paint_map_json     JSONB        NOT NULL DEFAULT '{}'::jsonb,
    tire_condition     VARCHAR(20)  CHECK (tire_condition IS NULL OR tire_condition IN ('good', 'moderate', 'replace_soon')),
    hybrid_soh_pct     SMALLINT     CHECK (hybrid_soh_pct IS NULL OR hybrid_soh_pct BETWEEN 0 AND 100),
    obd_fault_codes    JSONB        NOT NULL DEFAULT '[]'::jsonb,
    summary_notes      TEXT,
    inspected_at       TIMESTAMPTZ  NOT NULL DEFAULT now(),
    created_at         TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_inspection_reports_vehicle ON inspection_reports(vehicle_id, inspected_at DESC);

-- ── Historical Chassis Photo Archive (carVertical) & pHash Anti-Stolen Guard ─
CREATE TABLE IF NOT EXISTS chassis_photo_archive (
    id            SERIAL PRIMARY KEY,
    chassis_hash  VARCHAR(64) NOT NULL,
    vehicle_id    INTEGER     REFERENCES vehicles_3d(id) ON DELETE SET NULL,
    snapshot_url  TEXT        NOT NULL,
    mileage_km    INTEGER,
    auction_grade VARCHAR(10),
    captured_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_chassis_archive_hash ON chassis_photo_archive(chassis_hash, captured_at DESC);

CREATE TABLE IF NOT EXISTS frame_phashes (
    id          SERIAL PRIMARY KEY,
    vehicle_id  INTEGER     NOT NULL REFERENCES vehicles_3d(id) ON DELETE CASCADE,
    frame_index SMALLINT    NOT NULL DEFAULT 0,
    phash_hex   VARCHAR(64) NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_frame_phashes_hex ON frame_phashes(phash_hex);

-- ── Immutable Post-Publish Edit Audit Trail ─────────────────────────────────
CREATE TABLE IF NOT EXISTS listing_audit_events (
    id            BIGSERIAL PRIMARY KEY,
    vehicle_id    INTEGER      NOT NULL REFERENCES vehicles_3d(id) ON DELETE CASCADE,
    actor_user_id INTEGER      REFERENCES users(id) ON DELETE SET NULL,
    field_name    VARCHAR(40)  NOT NULL,
    old_value     TEXT,
    new_value     TEXT,
    flagged       BOOLEAN      NOT NULL DEFAULT false,
    created_at    TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_listing_audit_vehicle ON listing_audit_events(vehicle_id, created_at DESC);

-- ── Phase 2 [SCALE] Stub Tables (Escrow, e-Sign, Reverse Auction, Fintech) ──
CREATE TABLE IF NOT EXISTS escrow_transactions (
    id               SERIAL PRIMARY KEY,
    offer_id         INTEGER       REFERENCES vehicle_offers(id) ON DELETE SET NULL,
    vehicle_id       INTEGER       NOT NULL REFERENCES vehicles_3d(id) ON DELETE CASCADE,
    buyer_user_id    INTEGER       NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    seller_user_id   INTEGER       NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    amount_pkr       NUMERIC(14,0) NOT NULL CHECK (amount_pkr > 0),
    has_bank_lien    BOOLEAN       NOT NULL DEFAULT false,
    status           VARCHAR(24)   NOT NULL DEFAULT 'draft_stub'
                     CHECK (status IN ('draft_stub', 'awaiting_deposit', 'funded', 'biometric_pending', 'released', 'refunded')),
    provider         VARCHAR(40)   NOT NULL DEFAULT 'stub_partner_pending',
    created_at       TIMESTAMPTZ   NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sale_agreements (
    id               SERIAL PRIMARY KEY,
    vehicle_id       INTEGER       NOT NULL REFERENCES vehicles_3d(id) ON DELETE CASCADE,
    buyer_user_id    INTEGER       NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    seller_user_id   INTEGER       NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    agreed_price_pkr NUMERIC(14,0) NOT NULL,
    odometer_km      INTEGER,
    status           VARCHAR(24)   NOT NULL DEFAULT 'draft_stub',
    document_url     TEXT,
    created_at       TIMESTAMPTZ   NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS wholesale_auctions (
    id              SERIAL PRIMARY KEY,
    vehicle_id      INTEGER       NOT NULL REFERENCES vehicles_3d(id) ON DELETE CASCADE,
    seller_user_id  INTEGER       NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    reserve_price   NUMERIC(14,0),
    status          VARCHAR(20)   NOT NULL DEFAULT 'open'
                    CHECK (status IN ('open', 'closed', 'accepted', 'declined')),
    ends_at         TIMESTAMPTZ   NOT NULL DEFAULT (now() + interval '24 hours'),
    created_at      TIMESTAMPTZ   NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS wholesale_bids (
    id          SERIAL PRIMARY KEY,
    auction_id  INTEGER       NOT NULL REFERENCES wholesale_auctions(id) ON DELETE CASCADE,
    dealer_id   INTEGER       NOT NULL REFERENCES dealers(id) ON DELETE CASCADE,
    bid_amount  NUMERIC(14,0) NOT NULL CHECK (bid_amount > 0),
    notes       VARCHAR(300),
    created_at  TIMESTAMPTZ   NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS bank_prequal_requests (
    id              SERIAL PRIMARY KEY,
    vehicle_id      INTEGER       REFERENCES vehicles_3d(id) ON DELETE SET NULL,
    user_id         INTEGER       NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    city            VARCHAR(60)   NOT NULL,
    employment_type VARCHAR(30)   NOT NULL CHECK (employment_type IN ('salaried', 'business', 'self_employed')),
    monthly_income  NUMERIC(14,0) NOT NULL,
    down_payment    NUMERIC(14,0) NOT NULL,
    tenure_years    SMALLINT      NOT NULL CHECK (tenure_years BETWEEN 1 AND 7),
    status          VARCHAR(24)   NOT NULL DEFAULT 'stub_queued',
    created_at      TIMESTAMPTZ   NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS insurance_quote_requests (
    id            SERIAL PRIMARY KEY,
    vehicle_id    INTEGER       REFERENCES vehicles_3d(id) ON DELETE SET NULL,
    user_id       INTEGER       NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    vehicle_value NUMERIC(14,0) NOT NULL,
    coverage_type VARCHAR(24)   NOT NULL DEFAULT 'comprehensive',
    status        VARCHAR(24)   NOT NULL DEFAULT 'stub_queued',
    created_at    TIMESTAMPTZ   NOT NULL DEFAULT now()
);
