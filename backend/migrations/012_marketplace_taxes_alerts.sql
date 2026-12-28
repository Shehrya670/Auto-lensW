-- ============================================================================
-- 012 — AutoLens Phase 8 (Module G): Provincial On-Road Tax Schedules,
--       Saved Searches & Price-Drop Alerts, Price History & Listing Reports
-- ============================================================================

CREATE TABLE IF NOT EXISTS provincial_tax_schedules (
    id               SERIAL PRIMARY KEY,
    province         VARCHAR(16)   NOT NULL CHECK (province IN ('ict', 'punjab', 'sindh', 'kp')),
    reg_type         VARCHAR(16)   NOT NULL CHECK (reg_type IN ('new', 'transfer')),
    min_cc           INTEGER       NOT NULL CHECK (min_cc >= 0),
    max_cc           INTEGER       NOT NULL CHECK (max_cc >= min_cc),
    registration_fee NUMERIC(12,0) NOT NULL DEFAULT 0 CHECK (registration_fee >= 0),
    wht_filer        NUMERIC(12,0) NOT NULL DEFAULT 0 CHECK (wht_filer >= 0),
    wht_non_filer    NUMERIC(12,0) NOT NULL DEFAULT 0 CHECK (wht_non_filer >= 0),
    token_tax_annual NUMERIC(12,0) NOT NULL DEFAULT 0 CHECK (token_tax_annual >= 0),
    effective_date   DATE          NOT NULL DEFAULT CURRENT_DATE,
    source_note      VARCHAR(240),
    is_active        BOOLEAN       NOT NULL DEFAULT true,
    updated_at       TIMESTAMPTZ   NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_provincial_tax_lookup
    ON provincial_tax_schedules(province, reg_type, is_active, min_cc, max_cc);

-- Seed baseline Pakistani provincial transfer & new registration schedules (idempotent)
INSERT INTO provincial_tax_schedules
    (province, reg_type, min_cc, max_cc, registration_fee, wht_filer, wht_non_filer, token_tax_annual, effective_date, source_note)
SELECT v.*
FROM (VALUES
    ('ict',    'transfer', 0,    1000,  5500,  7500,   22500,  2500,  DATE '2025-07-01', 'ICT Excise & FBR Finance Act baseline'),
    ('ict',    'transfer', 1001, 1300,  8500,  12500,  37500,  5000,  DATE '2025-07-01', 'ICT Excise & FBR Finance Act baseline'),
    ('ict',    'transfer', 1301, 1600, 12000,  18750,  56250,  9000,  DATE '2025-07-01', 'ICT Excise & FBR Finance Act baseline'),
    ('ict',    'transfer', 1601, 1800, 16000,  37500, 112500, 12000,  DATE '2025-07-01', 'ICT Excise & FBR Finance Act baseline'),
    ('ict',    'transfer', 1801, 2000, 22000,  50000, 150000, 18000,  DATE '2025-07-01', 'ICT Excise & FBR Finance Act baseline'),
    ('ict',    'transfer', 2001, 9999, 35000,  90000, 270000, 30000,  DATE '2025-07-01', 'ICT Excise & FBR Finance Act baseline'),
    ('punjab', 'transfer', 0,    1000,  4500,  7500,   22500,  2000,  DATE '2025-07-01', 'Punjab Excise e-Pay & FBR baseline'),
    ('punjab', 'transfer', 1001, 1300,  7500,  12500,  37500,  4500,  DATE '2025-07-01', 'Punjab Excise e-Pay & FBR baseline'),
    ('punjab', 'transfer', 1301, 1600, 11500,  18750,  56250,  8500,  DATE '2025-07-01', 'Punjab Excise e-Pay & FBR baseline'),
    ('punjab', 'transfer', 1601, 1800, 15500,  37500, 112500, 11500,  DATE '2025-07-01', 'Punjab Excise e-Pay & FBR baseline'),
    ('punjab', 'transfer', 1801, 2000, 21000,  50000, 150000, 16500,  DATE '2025-07-01', 'Punjab Excise e-Pay & FBR baseline'),
    ('punjab', 'transfer', 2001, 9999, 32000,  90000, 270000, 28000,  DATE '2025-07-01', 'Punjab Excise e-Pay & FBR baseline'),
    ('sindh',  'transfer', 0,    1000,  4200,  7500,   22500,  1800,  DATE '2025-07-01', 'Sindh Excise & FBR baseline'),
    ('sindh',  'transfer', 1001, 1300,  6800,  12500,  37500,  4200,  DATE '2025-07-01', 'Sindh Excise & FBR baseline'),
    ('sindh',  'transfer', 1301, 1600, 10500,  18750,  56250,  7800,  DATE '2025-07-01', 'Sindh Excise & FBR baseline'),
    ('sindh',  'transfer', 1601, 1800, 14500,  37500, 112500, 11000,  DATE '2025-07-01', 'Sindh Excise & FBR baseline'),
    ('sindh',  'transfer', 1801, 2000, 19500,  50000, 150000, 15500,  DATE '2025-07-01', 'Sindh Excise & FBR baseline'),
    ('sindh',  'transfer', 2001, 9999, 30000,  90000, 270000, 26000,  DATE '2025-07-01', 'Sindh Excise & FBR baseline'),
    ('kp',     'transfer', 0,    1000,  3800,  7500,   22500,  1600,  DATE '2025-07-01', 'KP Excise & FBR baseline'),
    ('kp',     'transfer', 1001, 1300,  6200,  12500,  37500,  3800,  DATE '2025-07-01', 'KP Excise & FBR baseline'),
    ('kp',     'transfer', 1301, 1600,  9500,  18750,  56250,  7000,  DATE '2025-07-01', 'KP Excise & FBR baseline'),
    ('kp',     'transfer', 1601, 1800, 13500,  37500, 112500, 10000,  DATE '2025-07-01', 'KP Excise & FBR baseline'),
    ('kp',     'transfer', 1801, 2000, 18000,  50000, 150000, 14500,  DATE '2025-07-01', 'KP Excise & FBR baseline'),
    ('kp',     'transfer', 2001, 9999, 28000,  90000, 270000, 24000,  DATE '2025-07-01', 'KP Excise & FBR baseline')
) AS v(province, reg_type, min_cc, max_cc, registration_fee, wht_filer, wht_non_filer, token_tax_annual, effective_date, source_note)
WHERE NOT EXISTS (SELECT 1 FROM provincial_tax_schedules LIMIT 1);

CREATE TABLE IF NOT EXISTS saved_searches (
    id                SERIAL PRIMARY KEY,
    user_id           INTEGER      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name              VARCHAR(100) NOT NULL,
    filters           JSONB        NOT NULL DEFAULT '{}'::jsonb,
    frequency         VARCHAR(16)  NOT NULL DEFAULT 'instant' CHECK (frequency IN ('instant', 'daily')),
    channels          JSONB        NOT NULL DEFAULT '{"in_app":true,"email":true}'::jsonb,
    is_active         BOOLEAN      NOT NULL DEFAULT true,
    unsubscribe_token VARCHAR(64)  NOT NULL UNIQUE,
    last_notified_at  TIMESTAMPTZ,
    created_at        TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at        TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_saved_searches_user
    ON saved_searches(user_id, is_active);

CREATE TABLE IF NOT EXISTS vehicle_price_history (
    id         SERIAL PRIMARY KEY,
    vehicle_id INTEGER       NOT NULL REFERENCES vehicles_3d(id) ON DELETE CASCADE,
    old_price  NUMERIC(14,0) NOT NULL,
    new_price  NUMERIC(14,0) NOT NULL,
    drop_pct   NUMERIC(6,2),
    changed_at TIMESTAMPTZ   NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_vehicle_price_history_vehicle
    ON vehicle_price_history(vehicle_id, changed_at DESC);

CREATE TABLE IF NOT EXISTS listing_reports (
    id               SERIAL PRIMARY KEY,
    vehicle_id       INTEGER     NOT NULL REFERENCES vehicles_3d(id) ON DELETE CASCADE,
    reporter_user_id INTEGER     NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    reason           VARCHAR(40) NOT NULL
                     CHECK (reason IN ('odometer_fraud', 'fake_auction_sheet', 'misleading_price', 'sold_not_updated', 'duplicate_listing', 'other')),
    details          TEXT,
    status           VARCHAR(20) NOT NULL DEFAULT 'open'
                     CHECK (status IN ('open', 'resolved', 'dismissed')),
    resolved_by      INTEGER     REFERENCES users(id) ON DELETE SET NULL,
    resolution_notes TEXT,
    resolved_at      TIMESTAMPTZ,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_listing_reports_status
    ON listing_reports(status, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_listing_reports_vehicle_user
    ON listing_reports(vehicle_id, reporter_user_id, status);

DROP TRIGGER IF EXISTS trg_provincial_tax_schedules_updated_at ON provincial_tax_schedules;
CREATE TRIGGER trg_provincial_tax_schedules_updated_at BEFORE UPDATE ON provincial_tax_schedules
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS trg_saved_searches_updated_at ON saved_searches;
CREATE TRIGGER trg_saved_searches_updated_at BEFORE UPDATE ON saved_searches
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
