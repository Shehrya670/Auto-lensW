-- ============================================================================
-- 002 — DriveDeal new-car marketplace
--
-- Conventions
--   * Money is stored in whole PKR as NUMERIC(14,0).
--   * A NULL cost means "not provided by the dealer". It is never the same as
--     zero, and the Deal Score engine treats it explicitly (see
--     backend/services/dealScore.js).
--   * is_demo marks seed/demo rows so the UI can label them and they can never
--     be presented as real, verified businesses or official prices.
-- ============================================================================

-- Roles: buyer | dealer | admin (legacy rows may still say 'seller').
ALTER TABLE users ADD COLUMN IF NOT EXISTS city VARCHAR(60);
ALTER TABLE users ADD COLUMN IF NOT EXISTS budget_max NUMERIC(14,0);
ALTER TABLE users ADD COLUMN IF NOT EXISTS preferred_brands TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_demo BOOLEAN NOT NULL DEFAULT false;

-- ── Catalogue ───────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS car_brands (
    id          SERIAL PRIMARY KEY,
    name        VARCHAR(60)  NOT NULL UNIQUE,
    slug        VARCHAR(80)  NOT NULL UNIQUE,
    logo_url    TEXT,
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS car_models (
    id           SERIAL PRIMARY KEY,
    brand_id     INTEGER     NOT NULL REFERENCES car_brands(id) ON DELETE RESTRICT,
    name         VARCHAR(80) NOT NULL,
    slug         VARCHAR(120) NOT NULL UNIQUE,
    body_type    VARCHAR(20) NOT NULL
                 CHECK (body_type IN ('sedan','hatchback','suv','crossover','pickup','van')),
    launch_year  SMALLINT    CHECK (launch_year BETWEEN 1950 AND 2100),
    description  TEXT,
    image_url    TEXT,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (brand_id, name)
);
CREATE INDEX IF NOT EXISTS idx_car_models_brand ON car_models(brand_id);
CREATE INDEX IF NOT EXISTS idx_car_models_body ON car_models(body_type);

CREATE TABLE IF NOT EXISTS car_variants (
    id                    SERIAL PRIMARY KEY,
    model_id              INTEGER      NOT NULL REFERENCES car_models(id) ON DELETE RESTRICT,
    variant_name          VARCHAR(120) NOT NULL,
    slug                  VARCHAR(160) NOT NULL UNIQUE,
    model_year            SMALLINT     NOT NULL CHECK (model_year BETWEEN 1990 AND 2100),
    engine                VARCHAR(60),
    engine_cc             INTEGER      CHECK (engine_cc IS NULL OR engine_cc > 0),
    transmission          VARCHAR(20)  NOT NULL CHECK (transmission IN ('manual','automatic','cvt','dct')),
    fuel_type             VARCHAR(20)  NOT NULL CHECK (fuel_type IN ('petrol','diesel','hybrid','phev','electric')),
    seating_capacity      SMALLINT     CHECK (seating_capacity BETWEEN 1 AND 15),
    ex_factory_price      NUMERIC(14,0) CHECK (ex_factory_price IS NULL OR ex_factory_price > 0),
    price_effective_date  DATE,
    price_source          TEXT,
    price_is_demo         BOOLEAN      NOT NULL DEFAULT false,
    specifications        JSONB        NOT NULL DEFAULT '{}'::jsonb,
    image_url             TEXT,
    is_active             BOOLEAN      NOT NULL DEFAULT true,
    created_at            TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at            TIMESTAMPTZ  NOT NULL DEFAULT now(),
    UNIQUE (model_id, variant_name, model_year),
    -- Every price must say where it came from.
    CONSTRAINT car_variants_price_has_source
        CHECK (ex_factory_price IS NULL OR (price_source IS NOT NULL AND length(trim(price_source)) > 0))
);
CREATE INDEX IF NOT EXISTS idx_car_variants_model ON car_variants(model_id);
CREATE INDEX IF NOT EXISTS idx_car_variants_price ON car_variants(ex_factory_price);
CREATE INDEX IF NOT EXISTS idx_car_variants_filters ON car_variants(transmission, fuel_type) WHERE is_active;

-- ── Dealers ─────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS dealers (
    id                   SERIAL PRIMARY KEY,
    owner_user_id        INTEGER      NOT NULL UNIQUE REFERENCES users(id) ON DELETE RESTRICT,
    business_name        VARCHAR(150) NOT NULL,
    slug                 VARCHAR(160) NOT NULL UNIQUE,
    owner_name           VARCHAR(120),
    description          TEXT,
    phone                VARCHAR(30),
    email                VARCHAR(120),
    address              TEXT,
    city                 VARCHAR(60)  NOT NULL,
    dealership_type      VARCHAR(30)  NOT NULL DEFAULT 'independent'
                         CHECK (dealership_type IN ('authorized_3s','authorized_sales','independent')),
    registration_number  VARCHAR(80),
    verification_status  VARCHAR(20)  NOT NULL DEFAULT 'pending'
                         CHECK (verification_status IN ('pending','verified','rejected','suspended')),
    verification_notes   TEXT,
    verified_at          TIMESTAMPTZ,
    verified_by          INTEGER      REFERENCES users(id) ON DELETE SET NULL,
    is_demo              BOOLEAN      NOT NULL DEFAULT false,
    created_at           TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at           TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT dealers_verified_has_timestamp
        CHECK (verification_status <> 'verified' OR verified_at IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS idx_dealers_city ON dealers(city);
CREATE INDEX IF NOT EXISTS idx_dealers_status ON dealers(verification_status);

CREATE TABLE IF NOT EXISTS dealer_documents (
    id           SERIAL PRIMARY KEY,
    dealer_id    INTEGER     NOT NULL REFERENCES dealers(id) ON DELETE CASCADE,
    doc_type     VARCHAR(40) NOT NULL,
    file_url     TEXT        NOT NULL,   -- private storage URL, never exposed publicly
    uploaded_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_dealer_documents_dealer ON dealer_documents(dealer_id);

-- ── Inventory & offers ──────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS dealer_inventory (
    id                      SERIAL PRIMARY KEY,
    dealer_id               INTEGER     NOT NULL REFERENCES dealers(id) ON DELETE CASCADE,
    variant_id              INTEGER     NOT NULL REFERENCES car_variants(id) ON DELETE RESTRICT,
    colour                  VARCHAR(40) NOT NULL DEFAULT 'Any',
    stock_quantity          INTEGER     NOT NULL DEFAULT 0 CHECK (stock_quantity >= 0),
    availability_status     VARCHAR(20) NOT NULL DEFAULT 'on_order'
                            CHECK (availability_status IN ('in_stock','incoming','on_order','unavailable','sold')),
    delivery_estimate_days  INTEGER     CHECK (delivery_estimate_days IS NULL OR delivery_estimate_days BETWEEN 0 AND 365),
    created_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (dealer_id, variant_id, colour)
);
CREATE INDEX IF NOT EXISTS idx_dealer_inventory_variant ON dealer_inventory(variant_id);

CREATE TABLE IF NOT EXISTS dealer_offers (
    id                      SERIAL PRIMARY KEY,
    dealer_id               INTEGER       NOT NULL REFERENCES dealers(id) ON DELETE CASCADE,
    inventory_id            INTEGER       REFERENCES dealer_inventory(id) ON DELETE SET NULL,
    variant_id              INTEGER       NOT NULL REFERENCES car_variants(id) ON DELETE RESTRICT,
    city                    VARCHAR(60)   NOT NULL,
    colour                  VARCHAR(40),
    base_price              NUMERIC(14,0) NOT NULL CHECK (base_price > 0),
    -- NULL = not provided. Zero = explicitly none.
    discount_amount         NUMERIC(14,0) CHECK (discount_amount    IS NULL OR discount_amount    >= 0),
    additional_charges      NUMERIC(14,0) CHECK (additional_charges IS NULL OR additional_charges >= 0),
    insurance_cost          NUMERIC(14,0) CHECK (insurance_cost     IS NULL OR insurance_cost     >= 0),
    registration_cost       NUMERIC(14,0) CHECK (registration_cost  IS NULL OR registration_cost  >= 0),
    other_costs             NUMERIC(14,0) CHECK (other_costs        IS NULL OR other_costs        >= 0),
    other_costs_note        TEXT,
    booking_amount          NUMERIC(14,0) CHECK (booking_amount     IS NULL OR booking_amount     >= 0),
    booking_refundable      BOOLEAN,      -- NULL = not stated
    payment_terms           TEXT,
    refund_policy           TEXT,
    availability_status     VARCHAR(20)   CHECK (availability_status IS NULL OR
                            availability_status IN ('in_stock','incoming','on_order','unavailable')),
    delivery_estimate_days  INTEGER       CHECK (delivery_estimate_days IS NULL OR delivery_estimate_days BETWEEN 0 AND 365),
    offer_expiry            TIMESTAMPTZ   NOT NULL,
    status                  VARCHAR(20)   NOT NULL DEFAULT 'draft'
                            CHECK (status IN ('draft','published','paused','expired','suspended')),
    verification_status     VARCHAR(20)   NOT NULL DEFAULT 'unverified'
                            CHECK (verification_status IN ('unverified','verified','flagged')),
    -- Sponsored placement is labelled in the UI and is NEVER an input to the Deal Score.
    is_sponsored            BOOLEAN       NOT NULL DEFAULT false,
    is_demo                 BOOLEAN       NOT NULL DEFAULT false,
    view_count              INTEGER       NOT NULL DEFAULT 0,
    created_at              TIMESTAMPTZ   NOT NULL DEFAULT now(),
    updated_at              TIMESTAMPTZ   NOT NULL DEFAULT now(),
    CONSTRAINT dealer_offers_discount_le_base
        CHECK (discount_amount IS NULL OR discount_amount <= base_price),
    CONSTRAINT dealer_offers_booking_le_base
        CHECK (booking_amount IS NULL OR booking_amount <= base_price)
);
CREATE INDEX IF NOT EXISTS idx_dealer_offers_variant_live
    ON dealer_offers(variant_id, offer_expiry) WHERE status = 'published';
CREATE INDEX IF NOT EXISTS idx_dealer_offers_dealer ON dealer_offers(dealer_id);
CREATE INDEX IF NOT EXISTS idx_dealer_offers_city ON dealer_offers(city);

-- ── Deal Score ──────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS scoring_config (
    id          SERIAL PRIMARY KEY,
    version     VARCHAR(20) NOT NULL UNIQUE,
    weights     JSONB       NOT NULL,
    is_active   BOOLEAN     NOT NULL DEFAULT false,
    created_by  INTEGER     REFERENCES users(id) ON DELETE SET NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- At most one active configuration.
CREATE UNIQUE INDEX IF NOT EXISTS uq_scoring_config_active ON scoring_config(is_active) WHERE is_active;

INSERT INTO scoring_config (version, weights, is_active)
VALUES ('v1.0.0',
        '{"cost":35,"availability":25,"delivery":20,"reliability":10,"flexibility":10}'::jsonb,
        true)
ON CONFLICT (version) DO NOTHING;

CREATE TABLE IF NOT EXISTS offer_score_history (
    id                SERIAL PRIMARY KEY,
    offer_id          INTEGER      NOT NULL REFERENCES dealer_offers(id) ON DELETE CASCADE,
    total_score       NUMERIC(5,2) NOT NULL CHECK (total_score BETWEEN 0 AND 100),
    factor_breakdown  JSONB        NOT NULL,
    explanation       TEXT,
    missing_data      JSONB        NOT NULL DEFAULT '[]'::jsonb,
    is_estimated      BOOLEAN      NOT NULL DEFAULT false,
    scoring_version   VARCHAR(20)  NOT NULL,
    calculated_at     TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_offer_score_history_offer ON offer_score_history(offer_id, calculated_at DESC);

-- ── Buyer activity ──────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS saved_cars (
    id          SERIAL PRIMARY KEY,
    user_id     INTEGER     NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    variant_id  INTEGER     NOT NULL REFERENCES car_variants(id) ON DELETE CASCADE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (user_id, variant_id)
);

CREATE TABLE IF NOT EXISTS enquiries (
    id            SERIAL PRIMARY KEY,
    buyer_id      INTEGER     NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    dealer_id     INTEGER     NOT NULL REFERENCES dealers(id) ON DELETE CASCADE,
    variant_id    INTEGER     NOT NULL REFERENCES car_variants(id) ON DELETE RESTRICT,
    offer_id      INTEGER     REFERENCES dealer_offers(id) ON DELETE SET NULL,
    enquiry_type  VARCHAR(20) NOT NULL DEFAULT 'quotation'
                  CHECK (enquiry_type IN ('quotation','availability','contact')),
    message       TEXT,
    status        VARCHAR(20) NOT NULL DEFAULT 'new'
                  CHECK (status IN ('new','responded','quoted','closed_won','closed_lost','cancelled')),
    responded_at  TIMESTAMPTZ,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_enquiries_buyer ON enquiries(buyer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_enquiries_dealer ON enquiries(dealer_id, status);

CREATE TABLE IF NOT EXISTS quotations (
    id                SERIAL PRIMARY KEY,
    enquiry_id        INTEGER       NOT NULL REFERENCES enquiries(id) ON DELETE CASCADE,
    dealer_id         INTEGER       NOT NULL REFERENCES dealers(id) ON DELETE CASCADE,
    buyer_id          INTEGER       NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    offer_id          INTEGER       REFERENCES dealer_offers(id) ON DELETE SET NULL,
    quotation_number  VARCHAR(40)   NOT NULL UNIQUE,
    total_cost        NUMERIC(14,0) NOT NULL CHECK (total_cost > 0),
    cost_breakdown    JSONB         NOT NULL,
    terms             TEXT,
    valid_until       TIMESTAMPTZ   NOT NULL,
    created_at        TIMESTAMPTZ   NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_quotations_buyer ON quotations(buyer_id);

CREATE TABLE IF NOT EXISTS dealer_reviews (
    id                 SERIAL PRIMARY KEY,
    buyer_id           INTEGER     NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    dealer_id          INTEGER     NOT NULL REFERENCES dealers(id) ON DELETE CASCADE,
    rating             SMALLINT    NOT NULL CHECK (rating BETWEEN 1 AND 5),
    review             TEXT,
    purchase_verified  BOOLEAN     NOT NULL DEFAULT false,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (buyer_id, dealer_id)
);
CREATE INDEX IF NOT EXISTS idx_dealer_reviews_dealer ON dealer_reviews(dealer_id);

CREATE TABLE IF NOT EXISTS notifications (
    id          SERIAL PRIMARY KEY,
    user_id     INTEGER      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title       VARCHAR(160) NOT NULL,
    message     TEXT         NOT NULL,
    link        TEXT,
    read_at     TIMESTAMPTZ,
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_notifications_unread ON notifications(user_id) WHERE read_at IS NULL;

CREATE TABLE IF NOT EXISTS audit_logs (
    id             BIGSERIAL PRIMARY KEY,
    actor_user_id  INTEGER     REFERENCES users(id) ON DELETE SET NULL,
    action         VARCHAR(60) NOT NULL,
    entity_type    VARCHAR(40) NOT NULL,
    entity_id      INTEGER,
    metadata       JSONB       NOT NULL DEFAULT '{}'::jsonb,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON audit_logs(entity_type, entity_id);

-- ── updated_at triggers ─────────────────────────────────────────────────────
DO $$
DECLARE t TEXT;
BEGIN
    FOREACH t IN ARRAY ARRAY['car_variants','dealers','dealer_inventory','dealer_offers','enquiries']
    LOOP
        EXECUTE format('DROP TRIGGER IF EXISTS trg_%1$s_updated_at ON %1$I', t);
        EXECUTE format('CREATE TRIGGER trg_%1$s_updated_at BEFORE UPDATE ON %1$I
                        FOR EACH ROW EXECUTE FUNCTION update_updated_at_column()', t);
    END LOOP;
END $$;
