-- ============================================================================
-- 005 — AutoLens Phase 1 (Module B): 3D Vehicle Digital Twins, Interactive
--       Spin Frames, Interior Panoramas, Feature/Proof Hotspots & Telemetry
-- ============================================================================

-- Phase 0 completion: dedicated WhatsApp contact routing on user profiles.
ALTER TABLE users ADD COLUMN IF NOT EXISTS whatsapp_number VARCHAR(20);

-- ── 3D Vehicle Digital Twins ────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS vehicles_3d (
    id                    SERIAL PRIMARY KEY,
    slug                  VARCHAR(180) NOT NULL UNIQUE,
    owner_user_id         INTEGER      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    dealer_id             INTEGER      REFERENCES dealers(id) ON DELETE SET NULL,
    variant_id            INTEGER      REFERENCES car_variants(id) ON DELETE SET NULL,
    title                 VARCHAR(180) NOT NULL,
    make                  VARCHAR(60)  NOT NULL,
    model                 VARCHAR(80)  NOT NULL,
    variant_name          VARCHAR(120),
    model_year            SMALLINT     NOT NULL CHECK (model_year BETWEEN 1980 AND 2100),
    body_type             VARCHAR(20)  NOT NULL DEFAULT 'sedan'
                          CHECK (body_type IN ('sedan','hatchback','suv','crossover','pickup','van','kei')),
    city                  VARCHAR(60)  NOT NULL,
    registration_city     VARCHAR(60),
    registration_status   VARCHAR(20)  NOT NULL DEFAULT 'registered'
                          CHECK (registration_status IN ('registered','unregistered')),
    asking_price          NUMERIC(14,0) NOT NULL CHECK (asking_price > 0),
    mileage_km            INTEGER      CHECK (mileage_km IS NULL OR mileage_km >= 0),
    transmission          VARCHAR(20)  NOT NULL DEFAULT 'automatic'
                          CHECK (transmission IN ('manual','automatic','cvt','dct')),
    fuel_type             VARCHAR(20)  NOT NULL DEFAULT 'petrol'
                          CHECK (fuel_type IN ('petrol','diesel','hybrid','phev','electric')),
    exterior_color        VARCHAR(40),
    engine_cc             INTEGER      CHECK (engine_cc IS NULL OR engine_cc > 0),
    description           TEXT,
    whatsapp_number       VARCHAR(20),
    contact_phone         VARCHAR(20),
    auction_grade         VARCHAR(10),
    status                VARCHAR(20)  NOT NULL DEFAULT 'draft'
                          CHECK (status IN ('draft','processing','ready','published','paused','reserved','sold','archived')),
    verification_status   VARCHAR(24)  NOT NULL DEFAULT 'unverified'
                          CHECK (verification_status IN ('unverified','under_review','partially_verified','verified','flagged')),
    verification_summary  JSONB        NOT NULL DEFAULT '{}'::jsonb,
    is_public_marketplace BOOLEAN      NOT NULL DEFAULT true,
    is_demo               BOOLEAN      NOT NULL DEFAULT false,
    view_count            INTEGER      NOT NULL DEFAULT 0,
    whatsapp_click_count  INTEGER      NOT NULL DEFAULT 0,
    created_at            TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at            TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_vehicles_3d_status_public
    ON vehicles_3d(status, created_at DESC) WHERE is_public_marketplace;
CREATE INDEX IF NOT EXISTS idx_vehicles_3d_owner ON vehicles_3d(owner_user_id);
CREATE INDEX IF NOT EXISTS idx_vehicles_3d_dealer ON vehicles_3d(dealer_id) WHERE dealer_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_vehicles_3d_city ON vehicles_3d(city);

-- ── 360° Exterior Spin Frames ───────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS vehicle_spin_frames (
    id           SERIAL PRIMARY KEY,
    vehicle_id   INTEGER     NOT NULL REFERENCES vehicles_3d(id) ON DELETE CASCADE,
    frame_index  SMALLINT    NOT NULL CHECK (frame_index >= 0),
    angle_deg    SMALLINT    NOT NULL CHECK (angle_deg BETWEEN 0 AND 359),
    preview_url  TEXT        NOT NULL,
    high_res_url TEXT,
    masked_url   TEXT,
    studio_url   TEXT,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (vehicle_id, frame_index)
);
CREATE INDEX IF NOT EXISTS idx_vehicle_spin_frames_vehicle
    ON vehicle_spin_frames(vehicle_id, frame_index);

-- ── Interior 360° Cabin Panorama ────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS vehicle_interior_panoramas (
    id            SERIAL PRIMARY KEY,
    vehicle_id    INTEGER     NOT NULL UNIQUE REFERENCES vehicles_3d(id) ON DELETE CASCADE,
    panorama_url  TEXT        NOT NULL,
    preview_url   TEXT,
    default_yaw   SMALLINT    NOT NULL DEFAULT 0,
    default_pitch SMALLINT    NOT NULL DEFAULT 0,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ── Interactive Feature & Key Proof Hotspots ────────────────────────────────
CREATE TABLE IF NOT EXISTS vehicle_hotspots (
    id           SERIAL PRIMARY KEY,
    vehicle_id   INTEGER      NOT NULL REFERENCES vehicles_3d(id) ON DELETE CASCADE,
    hotspot_type VARCHAR(20)  NOT NULL DEFAULT 'feature'
                 CHECK (hotspot_type IN ('feature','proof_shot')),
    view_mode    VARCHAR(20)  NOT NULL DEFAULT 'exterior'
                 CHECK (view_mode IN ('exterior','interior')),
    title        VARCHAR(80)  NOT NULL,
    description  TEXT,
    category     VARCHAR(40),
    frame_index  SMALLINT     NOT NULL DEFAULT 0 CHECK (frame_index >= 0),
    x_pct        NUMERIC(5,2) NOT NULL CHECK (x_pct BETWEEN 0 AND 100),
    y_pct        NUMERIC(5,2) NOT NULL CHECK (y_pct BETWEEN 0 AND 100),
    closeup_url  TEXT,
    is_editable  BOOLEAN      NOT NULL DEFAULT true,
    sort_order   SMALLINT     NOT NULL DEFAULT 0,
    created_at   TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_vehicle_hotspots_vehicle
    ON vehicle_hotspots(vehicle_id, hotspot_type, sort_order);

-- ── Anonymized Buyer Engagement Telemetry ───────────────────────────────────
CREATE TABLE IF NOT EXISTS vehicle_telemetry_events (
    id           BIGSERIAL PRIMARY KEY,
    vehicle_id   INTEGER     NOT NULL REFERENCES vehicles_3d(id) ON DELETE CASCADE,
    session_hash VARCHAR(64),
    source       VARCHAR(20) NOT NULL DEFAULT 'direct'
                 CHECK (source IN ('whatsapp','marketplace','storefront','embed','direct')),
    event_type   VARCHAR(30) NOT NULL
                 CHECK (event_type IN ('view','dwell','interior_toggle','hotspot_click','voiceover_play','whatsapp_click','call_click','inquiry')),
    hotspot_id   INTEGER     REFERENCES vehicle_hotspots(id) ON DELETE SET NULL,
    duration_sec INTEGER     CHECK (duration_sec IS NULL OR duration_sec BETWEEN 0 AND 7200),
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_vehicle_telemetry_vehicle_time
    ON vehicle_telemetry_events(vehicle_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_vehicles_3d_updated_at ON vehicles_3d;
CREATE TRIGGER trg_vehicles_3d_updated_at BEFORE UPDATE ON vehicles_3d
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
