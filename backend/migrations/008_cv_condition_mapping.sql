-- ============================================================================
-- 008 — AutoLens Phase 4 (Module C): Automated CV Condition Mapping,
--       Multi-Frame Deduplicated Defects, Trim Classifier & Seller Disputes
-- ============================================================================

ALTER TABLE vehicles_3d
    ADD COLUMN IF NOT EXISTS cv_predicted_variant     VARCHAR(140),
    ADD COLUMN IF NOT EXISTS cv_trim_confidence       NUMERIC(4,3),
    ADD COLUMN IF NOT EXISTS trim_verification_status VARCHAR(24) NOT NULL DEFAULT 'pending'
        CHECK (trim_verification_status IN ('pending', 'confirmed', 'mismatch', 'review_required'));

CREATE TABLE IF NOT EXISTS vehicle_defects (
    id                     SERIAL PRIMARY KEY,
    vehicle_id             INTEGER      NOT NULL REFERENCES vehicles_3d(id) ON DELETE CASCADE,
    panel_zone             VARCHAR(60)  NOT NULL,
    defect_type            VARCHAR(24)  NOT NULL
                           CHECK (defect_type IN ('dent', 'scratch', 'scuff', 'cracked_lens', 'panel_gap')),
    severity               VARCHAR(16)  NOT NULL
                           CHECK (severity IN ('minor', 'moderate', 'major')),
    frame_index            SMALLINT     NOT NULL DEFAULT 0 CHECK (frame_index >= 0),
    frame_angle            SMALLINT     NOT NULL DEFAULT 0 CHECK (frame_angle BETWEEN 0 AND 359),
    x_pct                  NUMERIC(5,2) NOT NULL CHECK (x_pct BETWEEN 0 AND 100),
    y_pct                  NUMERIC(5,2) NOT NULL CHECK (y_pct BETWEEN 0 AND 100),
    crop_url               TEXT,
    macro_photo_url        TEXT,
    confidence             NUMERIC(4,3) NOT NULL CHECK (confidence BETWEEN 0 AND 1),
    seller_note            TEXT,
    seller_note_updated_at TIMESTAMPTZ,
    verified_by_cv         BOOLEAN      NOT NULL DEFAULT true,
    is_dismissed           BOOLEAN      NOT NULL DEFAULT false,
    created_at             TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_vehicle_defects_vehicle
    ON vehicle_defects(vehicle_id, is_dismissed, severity);

CREATE TABLE IF NOT EXISTS defect_disputes (
    id               SERIAL PRIMARY KEY,
    defect_id        INTEGER     NOT NULL REFERENCES vehicle_defects(id) ON DELETE CASCADE,
    vehicle_id       INTEGER     NOT NULL REFERENCES vehicles_3d(id) ON DELETE CASCADE,
    seller_user_id   INTEGER     NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    reason           TEXT        NOT NULL,
    status           VARCHAR(20) NOT NULL DEFAULT 'open'
                     CHECK (status IN ('open', 'upheld', 'removed')),
    resolved_by      INTEGER     REFERENCES users(id) ON DELETE SET NULL,
    resolution_notes TEXT,
    resolved_at      TIMESTAMPTZ,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_defect_disputes_status
    ON defect_disputes(status, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_defect_disputes_defect
    ON defect_disputes(defect_id);
