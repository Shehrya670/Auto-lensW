-- ============================================================================
-- 011 — AutoLens Phase 7 (Module F): B2B Dealership Virtual Showroom Microsites,
--       Multi-User Team Seats, White-Label Branding & Subscription Entitlements
-- ============================================================================

ALTER TABLE dealers
    ADD COLUMN IF NOT EXISTS logo_url          TEXT,
    ADD COLUMN IF NOT EXISTS banner_url        TEXT,
    ADD COLUMN IF NOT EXISTS map_lat           NUMERIC(9,6),
    ADD COLUMN IF NOT EXISTS map_lng           NUMERIC(9,6),
    ADD COLUMN IF NOT EXISTS business_hours    VARCHAR(200),
    ADD COLUMN IF NOT EXISTS branded_plate_url TEXT,
    ADD COLUMN IF NOT EXISTS studio_theme      VARCHAR(40) NOT NULL DEFAULT 'autolens_forest',
    ADD COLUMN IF NOT EXISTS whatsapp_number   VARCHAR(20);

CREATE TABLE IF NOT EXISTS dealer_members (
    id              SERIAL PRIMARY KEY,
    dealer_id       INTEGER      NOT NULL REFERENCES dealers(id) ON DELETE CASCADE,
    user_id         INTEGER      REFERENCES users(id) ON DELETE SET NULL,
    full_name       VARCHAR(120) NOT NULL,
    email           VARCHAR(255) NOT NULL,
    role            VARCHAR(24)  NOT NULL DEFAULT 'sales_agent'
                    CHECK (role IN ('owner', 'sales_agent')),
    whatsapp_number VARCHAR(20),
    is_active       BOOLEAN      NOT NULL DEFAULT true,
    created_at      TIMESTAMPTZ  NOT NULL DEFAULT now(),
    UNIQUE (dealer_id, email)
);

CREATE INDEX IF NOT EXISTS idx_dealer_members_dealer
    ON dealer_members(dealer_id, is_active);

CREATE TABLE IF NOT EXISTS dealer_subscriptions (
    id                  SERIAL PRIMARY KEY,
    dealer_id           INTEGER     NOT NULL UNIQUE REFERENCES dealers(id) ON DELETE CASCADE,
    tier                VARCHAR(24) NOT NULL DEFAULT 'starter'
                        CHECK (tier IN ('starter', 'pro', 'enterprise')),
    monthly_scan_quota  INTEGER     NOT NULL DEFAULT 15 CHECK (monthly_scan_quota > 0),
    seat_limit          SMALLINT    NOT NULL DEFAULT 2 CHECK (seat_limit BETWEEN 1 AND 50),
    white_label_enabled BOOLEAN     NOT NULL DEFAULT false,
    expires_at          TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE vehicles_3d
    ADD COLUMN IF NOT EXISTS assigned_member_id INTEGER REFERENCES dealer_members(id) ON DELETE SET NULL;

DROP TRIGGER IF EXISTS trg_dealer_subscriptions_updated_at ON dealer_subscriptions;
CREATE TRIGGER trg_dealer_subscriptions_updated_at BEFORE UPDATE ON dealer_subscriptions
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
