-- ============================================================================
-- 013 — AutoLens Phase 10A: Dual-Engine 3D Architecture
--       Front-Line True Free-Orbit 3D Gaussian Splatting (.spz / .ksplat / .glb)
--       + Instant-Load / Fallback AI-Enhanced 360° Digital Spin
-- ============================================================================

-- ── 3D Volumetric Reconstruction Assets (Gaussian Splatting / Mesh) ─────────
CREATE TABLE IF NOT EXISTS vehicle_3d_models (
    id                  SERIAL PRIMARY KEY,
    vehicle_id          INTEGER      NOT NULL UNIQUE REFERENCES vehicles_3d(id) ON DELETE CASCADE,
    engine              VARCHAR(24)  NOT NULL DEFAULT 'gsplat_spz'
                        CHECK (engine IN ('gsplat_spz', 'gsplat_ksplat', 'glb')),
    status              VARCHAR(24)  NOT NULL DEFAULT 'queued'
                        CHECK (status IN ('queued', 'extracting_poses', 'training', 'compressing', 'ready', 'failed')),
    splat_url           TEXT,
    splat_preview_url   TEXT,
    point_count         INTEGER      CHECK (point_count IS NULL OR point_count >= 0),
    file_size_bytes     BIGINT       CHECK (file_size_bytes IS NULL OR file_size_bytes >= 0),
    preview_size_bytes  BIGINT       CHECK (preview_size_bytes IS NULL OR preview_size_bytes >= 0),
    quality_psnr        NUMERIC(5,2) CHECK (quality_psnr IS NULL OR quality_psnr >= 0),
    default_camera_json JSONB        NOT NULL DEFAULT '{
        "position": [0.0, 1.35, 4.6],
        "target": [0.0, 0.72, 0.0],
        "fov": 38,
        "minDistance": 1.6,
        "maxDistance": 9.0,
        "minPolarAngle": 0.26,
        "maxPolarAngle": 1.50
    }'::jsonb,
    bounds_json         JSONB,
    gpu_seconds         NUMERIC(8,2) CHECK (gpu_seconds IS NULL OR gpu_seconds >= 0),
    worker_job_id       VARCHAR(120),
    error_message       TEXT,
    created_at          TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_vehicle_3d_models_status
    ON vehicle_3d_models(status, updated_at DESC);

-- ── Optional 3D World-Space Anchors for Pin Projection in Free-Orbit 3D ─────
ALTER TABLE vehicle_hotspots
    ADD COLUMN IF NOT EXISTS world_x NUMERIC(8,4),
    ADD COLUMN IF NOT EXISTS world_y NUMERIC(8,4),
    ADD COLUMN IF NOT EXISTS world_z NUMERIC(8,4);

ALTER TABLE vehicle_defects
    ADD COLUMN IF NOT EXISTS world_x NUMERIC(8,4),
    ADD COLUMN IF NOT EXISTS world_y NUMERIC(8,4),
    ADD COLUMN IF NOT EXISTS world_z NUMERIC(8,4);

-- ── Dual-Engine Telemetry Events ────────────────────────────────────────────
ALTER TABLE vehicle_telemetry_events
    DROP CONSTRAINT IF EXISTS vehicle_telemetry_events_event_type_check;

ALTER TABLE vehicle_telemetry_events
    ADD CONSTRAINT vehicle_telemetry_events_event_type_check
    CHECK (event_type IN (
        'view',
        'dwell',
        'interior_toggle',
        'hotspot_click',
        'voiceover_play',
        'whatsapp_click',
        'call_click',
        'inquiry',
        'mode_3d_loaded',
        'mode_3d_fallback',
        'mode_3d_toggle'
    ));

DROP TRIGGER IF EXISTS trg_vehicle_3d_models_updated_at ON vehicle_3d_models;
CREATE TRIGGER trg_vehicle_3d_models_updated_at BEFORE UPDATE ON vehicle_3d_models
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
