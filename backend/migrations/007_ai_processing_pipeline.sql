-- ============================================================================
-- 007 — AutoLens Phase 3: Cloud AI Processing Pipeline, Per-Stage Telemetry,
--       License Plate Privacy Masking & AI Virtual Studio Jobs
-- ============================================================================

CREATE TABLE IF NOT EXISTS processing_jobs (
    id                 SERIAL PRIMARY KEY,
    vehicle_id         INTEGER     NOT NULL REFERENCES vehicles_3d(id) ON DELETE CASCADE,
    triggered_by       INTEGER     REFERENCES users(id) ON DELETE SET NULL,
    status             VARCHAR(24) NOT NULL DEFAULT 'queued'
                       CHECK (status IN ('queued', 'running', 'completed', 'completed_degraded', 'failed')),
    current_stage      VARCHAR(40),
    progress_pct       SMALLINT    NOT NULL DEFAULT 0 CHECK (progress_pct BETWEEN 0 AND 100),
    studio_mode        VARCHAR(24) NOT NULL DEFAULT 'none'
                       CHECK (studio_mode IN ('none', 'studio_clean', 'dealer_branded')),
    plate_mode         VARCHAR(24) NOT NULL DEFAULT 'blur'
                       CHECK (plate_mode IN ('blur', 'dealer_logo', 'none')),
    retry_count        SMALLINT    NOT NULL DEFAULT 0 CHECK (retry_count >= 0),
    sla_target_ms      INTEGER     NOT NULL DEFAULT 300000,
    total_duration_ms  INTEGER,
    error_summary      TEXT,
    started_at         TIMESTAMPTZ,
    completed_at       TIMESTAMPTZ,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_processing_jobs_vehicle
    ON processing_jobs(vehicle_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_processing_jobs_status
    ON processing_jobs(status, created_at DESC);

CREATE TABLE IF NOT EXISTS processing_stage_logs (
    id            SERIAL PRIMARY KEY,
    job_id        INTEGER     NOT NULL REFERENCES processing_jobs(id) ON DELETE CASCADE,
    stage_name    VARCHAR(40) NOT NULL,
    status        VARCHAR(20) NOT NULL DEFAULT 'pending'
                  CHECK (status IN ('pending', 'running', 'completed', 'degraded', 'failed', 'skipped')),
    attempts      SMALLINT    NOT NULL DEFAULT 0,
    duration_ms   INTEGER,
    output_json   JSONB       NOT NULL DEFAULT '{}'::jsonb,
    error_message TEXT,
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (job_id, stage_name)
);

CREATE INDEX IF NOT EXISTS idx_processing_stage_logs_job
    ON processing_stage_logs(job_id, id ASC);

DROP TRIGGER IF EXISTS trg_processing_jobs_updated_at ON processing_jobs;
CREATE TRIGGER trg_processing_jobs_updated_at BEFORE UPDATE ON processing_jobs
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
