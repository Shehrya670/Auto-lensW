-- ============================================================================
-- 014 — AutoLens v2.0 Wave A & B: Remove Legacy DriveDeal New-Car Tables,
--       Add [MVP] Columns & Core Transaction / Privacy / Deal Flow Tables
-- ============================================================================

-- ── Drop Legacy DriveDeal New-Car Comparison & Static 2D Listing Tables ─────
-- NOTE: Shared taxonomy tables (car_brands, car_models, car_variants) and core
-- platform tables (users, dealers, dealer_documents, dealer_reviews,
-- notifications, audit_logs) are intentionally RETAINED.
DROP TABLE IF EXISTS quotations CASCADE;
DROP TABLE IF EXISTS enquiries CASCADE;
DROP TABLE IF EXISTS offer_score_history CASCADE;
DROP TABLE IF EXISTS scoring_config CASCADE;
DROP TABLE IF EXISTS dealer_offers CASCADE;
DROP TABLE IF EXISTS dealer_inventory CASCADE;
DROP TABLE IF EXISTS saved_cars CASCADE;
DROP TABLE IF EXISTS user_favorites CASCADE;
DROP TABLE IF EXISTS car_images CASCADE;
DROP TABLE IF EXISTS cars CASCADE;

-- ── v2.0 [MVP] Trust, Privacy & Deal Metadata on vehicles_3d ────────────────
ALTER TABLE vehicles_3d
    ADD COLUMN IF NOT EXISTS phone_privacy       BOOLEAN      NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS open_to_exchange    BOOLEAN      NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS is_fixed_price      BOOLEAN      NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS warranty_badge      VARCHAR(60),
    ADD COLUMN IF NOT EXISTS return_window_days  SMALLINT     CHECK (return_window_days IS NULL OR return_window_days BETWEEN 0 AND 90),
    ADD COLUMN IF NOT EXISTS published_at        TIMESTAMPTZ;

UPDATE vehicles_3d SET published_at = created_at WHERE published_at IS NULL AND status IN ('published', 'reserved', 'sold');

-- ── Saved 3D Vehicles Shortlist (Replaces legacy saved_cars) ────────────────
CREATE TABLE IF NOT EXISTS saved_vehicles_3d (
    id         SERIAL PRIMARY KEY,
    user_id    INTEGER     NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    vehicle_id INTEGER     NOT NULL REFERENCES vehicles_3d(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (user_id, vehicle_id)
);
CREATE INDEX IF NOT EXISTS idx_saved_vehicles_3d_user ON saved_vehicles_3d(user_id, created_at DESC);

-- ── React Native Push Notification Device Tokens (FCM / APNs ready) ─────────
CREATE TABLE IF NOT EXISTS user_device_tokens (
    id          SERIAL PRIMARY KEY,
    user_id     INTEGER      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    platform    VARCHAR(16)  NOT NULL CHECK (platform IN ('ios', 'android', 'web')),
    push_token  VARCHAR(512) NOT NULL UNIQUE,
    device_name VARCHAR(100),
    is_active   BOOLEAN      NOT NULL DEFAULT true,
    updated_at  TIMESTAMPTZ  NOT NULL DEFAULT now(),
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_user_device_tokens_user ON user_device_tokens(user_id) WHERE is_active;

-- ── Privacy-First In-App Buyer <-> Seller Chat ──────────────────────────────
CREATE TABLE IF NOT EXISTS vehicle_chat_threads (
    id                    SERIAL PRIMARY KEY,
    vehicle_id            INTEGER     NOT NULL REFERENCES vehicles_3d(id) ON DELETE CASCADE,
    buyer_user_id         INTEGER     NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    seller_user_id        INTEGER     NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    phone_reveal_approved BOOLEAN     NOT NULL DEFAULT false,
    last_message_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (vehicle_id, buyer_user_id)
);
CREATE INDEX IF NOT EXISTS idx_chat_threads_buyer ON vehicle_chat_threads(buyer_user_id, last_message_at DESC);
CREATE INDEX IF NOT EXISTS idx_chat_threads_seller ON vehicle_chat_threads(seller_user_id, last_message_at DESC);

CREATE TABLE IF NOT EXISTS vehicle_chat_messages (
    id              BIGSERIAL PRIMARY KEY,
    thread_id       INTEGER     NOT NULL REFERENCES vehicle_chat_threads(id) ON DELETE CASCADE,
    sender_user_id  INTEGER     NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    body            TEXT        NOT NULL,
    message_type    VARCHAR(20) NOT NULL DEFAULT 'text'
                    CHECK (message_type IN ('text', 'offer_event', 'booking_event', 'system')),
    scam_warning    BOOLEAN     NOT NULL DEFAULT false,
    read_at         TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_chat_messages_thread ON vehicle_chat_messages(thread_id, created_at ASC);

-- ── Structured Make an Offer / Counter-Offer / Exchange Proposals ───────────
CREATE TABLE IF NOT EXISTS vehicle_offers (
    id                   SERIAL PRIMARY KEY,
    vehicle_id           INTEGER       NOT NULL REFERENCES vehicles_3d(id) ON DELETE CASCADE,
    buyer_user_id        INTEGER       NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    seller_user_id       INTEGER       NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    offered_price        NUMERIC(14,0) NOT NULL CHECK (offered_price > 0),
    counter_price        NUMERIC(14,0) CHECK (counter_price IS NULL OR counter_price > 0),
    exchange_vehicle_id  INTEGER       REFERENCES vehicles_3d(id) ON DELETE SET NULL,
    exchange_note        VARCHAR(300),
    message              VARCHAR(500),
    status               VARCHAR(20)   NOT NULL DEFAULT 'pending'
                         CHECK (status IN ('pending', 'countered', 'accepted', 'declined', 'withdrawn', 'expired')),
    valid_until          TIMESTAMPTZ,
    responded_at         TIMESTAMPTZ,
    created_at           TIMESTAMPTZ   NOT NULL DEFAULT now(),
    updated_at           TIMESTAMPTZ   NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_vehicle_offers_vehicle ON vehicle_offers(vehicle_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_vehicle_offers_buyer ON vehicle_offers(buyer_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_vehicle_offers_seller ON vehicle_offers(seller_user_id, created_at DESC);

-- ── Test Drive & 200-Pt Physical Inspection Bookings ────────────────────────
CREATE TABLE IF NOT EXISTS test_drive_bookings (
    id                  SERIAL PRIMARY KEY,
    vehicle_id          INTEGER     NOT NULL REFERENCES vehicles_3d(id) ON DELETE CASCADE,
    buyer_user_id       INTEGER     NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    seller_user_id      INTEGER     NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    booking_type        VARCHAR(24) NOT NULL DEFAULT 'test_drive'
                        CHECK (booking_type IN ('test_drive', 'physical_inspection')),
    meeting_mode        VARCHAR(24) NOT NULL DEFAULT 'showroom_visit'
                        CHECK (meeting_mode IN ('showroom_visit', 'seller_location', 'doorstep')),
    preferred_date      DATE        NOT NULL,
    preferred_slot      VARCHAR(32) NOT NULL,
    location_note       VARCHAR(240),
    notes               VARCHAR(400),
    status              VARCHAR(24) NOT NULL DEFAULT 'requested'
                        CHECK (status IN ('requested', 'confirmed', 'completed', 'cancelled')),
    cancellation_reason VARCHAR(240),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_test_drive_vehicle ON test_drive_bookings(vehicle_id, preferred_date);
CREATE INDEX IF NOT EXISTS idx_test_drive_buyer ON test_drive_bookings(buyer_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_test_drive_seller ON test_drive_bookings(seller_user_id, created_at DESC);

-- ── Pakistan Biometric Transfer & Closing Checklists ────────────────────────
CREATE TABLE IF NOT EXISTS transfer_checklists (
    id               SERIAL PRIMARY KEY,
    offer_id         INTEGER     NOT NULL UNIQUE REFERENCES vehicle_offers(id) ON DELETE CASCADE,
    vehicle_id       INTEGER     NOT NULL REFERENCES vehicles_3d(id) ON DELETE CASCADE,
    buyer_user_id    INTEGER     NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    seller_user_id   INTEGER     NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    items_json       JSONB       NOT NULL DEFAULT '[
        {"key":"smart_card","label":"Original Smart Card / Registration Book & File verified","done":false},
        {"key":"nadra_biometric","label":"NADRA Biometric Transfer Slip completed","done":false},
        {"key":"token_tax","label":"Token Tax paid up to date","done":false},
        {"key":"chassis_match","label":"Physical engine & chassis numbers matched with docs","done":false},
        {"key":"cnic_copies","label":"Buyer & Seller CNIC copies exchanged","done":false},
        {"key":"excise_receipt","label":"Excise Transfer Fee receipt uploaded","done":false}
    ]'::jsonb,
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ── Car Finance / Auto-Loan Rate Presets (Conventional & Islamic) ───────────
CREATE TABLE IF NOT EXISTS finance_rate_presets (
    id              SERIAL PRIMARY KEY,
    bank_label      VARCHAR(80)  NOT NULL,
    financing_type  VARCHAR(24)  NOT NULL CHECK (financing_type IN ('conventional', 'islamic_ijarah', 'islamic_murabaha')),
    annual_rate_pct NUMERIC(5,2) NOT NULL CHECK (annual_rate_pct BETWEEN 0 AND 60),
    min_down_pct    SMALLINT     NOT NULL DEFAULT 20,
    max_tenure_yrs  SMALLINT     NOT NULL DEFAULT 7,
    is_active       BOOLEAN      NOT NULL DEFAULT true,
    updated_at      TIMESTAMPTZ  NOT NULL DEFAULT now()
);

INSERT INTO finance_rate_presets (bank_label, financing_type, annual_rate_pct, min_down_pct, max_tenure_yrs)
SELECT v.*
FROM (VALUES
    ('Standard Bank Auto Loan (Benchmark)',   'conventional',     18.50, 30, 5),
    ('Islamic Car Ijarah (Benchmark)',        'islamic_ijarah',   17.75, 30, 5),
    ('Islamic Diminishing Musharakah (Est.)', 'islamic_murabaha', 17.25, 25, 7)
) AS v(bank_label, financing_type, annual_rate_pct, min_down_pct, max_tenure_yrs)
WHERE NOT EXISTS (SELECT 1 FROM finance_rate_presets LIMIT 1);

DROP TRIGGER IF EXISTS trg_vehicle_offers_updated_at ON vehicle_offers;
CREATE TRIGGER trg_vehicle_offers_updated_at BEFORE UPDATE ON vehicle_offers
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS trg_test_drive_bookings_updated_at ON test_drive_bookings;
CREATE TRIGGER trg_test_drive_bookings_updated_at BEFORE UPDATE ON test_drive_bookings
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS trg_transfer_checklists_updated_at ON transfer_checklists;
CREATE TRIGGER trg_transfer_checklists_updated_at BEFORE UPDATE ON transfer_checklists
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
