-- ============================================================================
-- 006 — AutoLens Phase 2 (Module A): Guided Capture Studio, Resumable Chunked
--       Upload Sessions & Live-Capture Liveness Metadata
-- ============================================================================

CREATE TABLE IF NOT EXISTS capture_upload_sessions (
    id                VARCHAR(64) PRIMARY KEY,
    vehicle_id        INTEGER     NOT NULL REFERENCES vehicles_3d(id) ON DELETE CASCADE,
    user_id           INTEGER     NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    scan_mode         VARCHAR(20) NOT NULL DEFAULT 'verified_live'
                      CHECK (scan_mode IN ('verified_live', 'standard')),
    total_chunks      SMALLINT    NOT NULL CHECK (total_chunks BETWEEN 1 AND 200),
    chunk_size_bytes  INTEGER     NOT NULL DEFAULT 524288 CHECK (chunk_size_bytes BETWEEN 1024 AND 10485760),
    received_chunks   SMALLINT    NOT NULL DEFAULT 0 CHECK (received_chunks >= 0),
    status            VARCHAR(20) NOT NULL DEFAULT 'uploading'
                      CHECK (status IN ('uploading', 'completed', 'failed', 'expired')),
    liveness_manifest JSONB       NOT NULL DEFAULT '{}'::jsonb,
    liveness_status   VARCHAR(20) NOT NULL DEFAULT 'pending'
                      CHECK (liveness_status IN ('pending', 'passed', 'flagged', 'rejected')),
    liveness_notes    TEXT,
    expires_at        TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '48 hours'),
    created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_capture_sessions_vehicle
    ON capture_upload_sessions(vehicle_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_capture_sessions_user
    ON capture_upload_sessions(user_id, status);

CREATE TABLE IF NOT EXISTS capture_upload_chunks (
    session_id      VARCHAR(64) NOT NULL REFERENCES capture_upload_sessions(id) ON DELETE CASCADE,
    chunk_index     SMALLINT    NOT NULL CHECK (chunk_index >= 0),
    asset_kind      VARCHAR(24) NOT NULL
                    CHECK (asset_kind IN ('exterior_frame', 'interior_panorama', 'proof_shot', 'document', 'flaw_macro')),
    asset_meta      JSONB       NOT NULL DEFAULT '{}'::jsonb,
    sha256_checksum VARCHAR(64) NOT NULL,
    byte_size       INTEGER     NOT NULL CHECK (byte_size >= 0),
    storage_url     TEXT        NOT NULL,
    uploaded_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (session_id, chunk_index)
);

CREATE INDEX IF NOT EXISTS idx_capture_chunks_kind
    ON capture_upload_chunks(session_id, asset_kind);

DROP TRIGGER IF EXISTS trg_capture_upload_sessions_updated_at ON capture_upload_sessions;
CREATE TRIGGER trg_capture_upload_sessions_updated_at BEFORE UPDATE ON capture_upload_sessions
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
