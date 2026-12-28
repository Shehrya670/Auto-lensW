-- ============================================================================
-- 016 — AutoLens v2.0 Phases 3–5 Schema Extensions:
--       Reservations (48h hold), Dealer Agent Assignment,
--       Phone/WhatsApp OTP, Passwordless Magic Codes, Seller KYC Vault,
--       Stolen/CPLC Check Slot, Safe Meeting Spots & Platform Settings
-- ============================================================================

ALTER TABLE vehicles_3d
    ADD COLUMN IF NOT EXISTS reserved_for_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS reserved_until       TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS assigned_member_id   INTEGER REFERENCES dealer_members(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS fraud_flags_json     JSONB   NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE users
    ADD COLUMN IF NOT EXISTS phone_verified      BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS kyc_status          VARCHAR(20) NOT NULL DEFAULT 'unverified'
        CHECK (kyc_status IN ('unverified', 'pending', 'verified', 'rejected'));

-- ── Phone / WhatsApp OTP & Passwordless Magic Codes (FR-AUTH-06 / FR-AUTH-07) ─
CREATE TABLE IF NOT EXISTS auth_otps (
    id          SERIAL PRIMARY KEY,
    user_id     INTEGER     REFERENCES users(id) ON DELETE CASCADE,
    channel     VARCHAR(20) NOT NULL CHECK (channel IN ('phone_otp', 'whatsapp_otp', 'magic_login')),
    target      VARCHAR(120) NOT NULL,
    code_hash   VARCHAR(64) NOT NULL,
    expires_at  TIMESTAMPTZ NOT NULL,
    consumed_at TIMESTAMPTZ,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_auth_otps_target ON auth_otps(target, channel, created_at DESC);

-- ── Seller CNIC + Selfie KYC (Private Vault Only — FR-AUTH-08 / FR-ESC-01) ───
CREATE TABLE IF NOT EXISTS seller_kyc_submissions (
    id                SERIAL PRIMARY KEY,
    user_id           INTEGER      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    cnic_hash         VARCHAR(64)  NOT NULL,
    cnic_masked       VARCHAR(24)  NOT NULL,
    full_name_on_cnic VARCHAR(120) NOT NULL,
    front_vault_key   TEXT,
    selfie_vault_key  TEXT,
    status            VARCHAR(20)  NOT NULL DEFAULT 'pending'
                      CHECK (status IN ('pending', 'verified', 'rejected')),
    admin_notes       TEXT,
    reviewed_by       INTEGER      REFERENCES users(id) ON DELETE SET NULL,
    reviewed_at       TIMESTAMPTZ,
    created_at        TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_seller_kyc_status ON seller_kyc_submissions(status, created_at DESC);

-- ── Stolen / Snatched Vehicle Registry Check Slot (FR-DOC-09) ────────────────
CREATE TABLE IF NOT EXISTS stolen_vehicle_checks (
    id                  SERIAL PRIMARY KEY,
    vehicle_id          INTEGER     REFERENCES vehicles_3d(id) ON DELETE SET NULL,
    chassis_or_reg      VARCHAR(60) NOT NULL,
    registry_source     VARCHAR(40) NOT NULL DEFAULT 'cplc_safe_cities_stub',
    status              VARCHAR(24) NOT NULL DEFAULT 'clear_stub'
                        CHECK (status IN ('clear_stub', 'clear', 'flagged', 'pending_manual')),
    notes               TEXT,
    checked_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ── Verified Safe Meeting Spots Directory (FR-TRUST-05) ──────────────────────
CREATE TABLE IF NOT EXISTS safe_meeting_spots (
    id          SERIAL PRIMARY KEY,
    city        VARCHAR(60)  NOT NULL,
    name        VARCHAR(160) NOT NULL,
    address     VARCHAR(300) NOT NULL,
    spot_type   VARCHAR(30)  NOT NULL DEFAULT 'partner_hub',
    hours       VARCHAR(100) NOT NULL DEFAULT '10:00 AM – 8:00 PM',
    is_active   BOOLEAN      NOT NULL DEFAULT true,
    UNIQUE (city, name)
);

INSERT INTO safe_meeting_spots (city, name, address, spot_type, hours) VALUES
    ('Islamabad', 'AutoLens Safe Hub — Blue Area', 'Jinnah Avenue Parking Plaza, Blue Area, Islamabad', 'partner_hub', '10:00 AM – 8:00 PM'),
    ('Islamabad', 'G-9 Markaz Auto Plaza', 'Karachi Company Daylight Inspection Zone, Sector G-9', 'public_hub', '10:00 AM – 7:00 PM'),
    ('Rawalpindi', 'Saddar Mall Inspection Point', 'Bank Road / Mall Road Parking, Saddar, Rawalpindi', 'public_hub', '10:00 AM – 8:00 PM'),
    ('Lahore', 'Gulberg III Main Boulevard Hub', 'Liberty Roundabout Inspection Bay, Gulberg III, Lahore', 'partner_hub', '10:00 AM – 8:30 PM'),
    ('Karachi', 'Clifton Block 4 Safe Meet Point', 'Park Towers Public Parking Bay, Clifton, Karachi', 'partner_hub', '11:00 AM – 9:00 PM')
ON CONFLICT (city, name) DO NOTHING;

-- ── Platform Settings (Free-Launch Toggle & Runtime Flags — FR-ADM-03) ───────
CREATE TABLE IF NOT EXISTS platform_settings (
    setting_key   VARCHAR(64) PRIMARY KEY,
    setting_value JSONB       NOT NULL DEFAULT '{}'::jsonb,
    updated_by    INTEGER     REFERENCES users(id) ON DELETE SET NULL,
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO platform_settings (setting_key, setting_value) VALUES
    ('free_launch_mode', '{"enabled": true, "note": "Free launch / FYP mode unlocks all B2B dealership features."}'::jsonb)
ON CONFLICT (setting_key) DO NOTHING;

-- ── Social Syndication Export Jobs (FR-3D-10) ────────────────────────────────
CREATE TABLE IF NOT EXISTS syndication_exports (
    id          SERIAL PRIMARY KEY,
    vehicle_id  INTEGER     NOT NULL REFERENCES vehicles_3d(id) ON DELETE CASCADE,
    user_id     INTEGER     REFERENCES users(id) ON DELETE SET NULL,
    format      VARCHAR(30) NOT NULL DEFAULT 'pack_json',
    status      VARCHAR(24) NOT NULL DEFAULT 'ready_stub',
    payload     JSONB       NOT NULL DEFAULT '{}'::jsonb,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
