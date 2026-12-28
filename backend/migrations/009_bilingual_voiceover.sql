-- ============================================================================
-- 009 — AutoLens Phase 5 (Module D): Localized Bilingual Urdu/English AI
--       Voiceover Scripts, WebVTT Captions & Synchronized 3D Camera Cues
-- ============================================================================

CREATE TABLE IF NOT EXISTS vehicle_voiceovers (
    id                   SERIAL PRIMARY KEY,
    vehicle_id           INTEGER     NOT NULL REFERENCES vehicles_3d(id) ON DELETE CASCADE,
    language             VARCHAR(8)  NOT NULL CHECK (language IN ('ur', 'en')),
    script_text          TEXT        NOT NULL,
    audio_url            TEXT,
    captions_vtt         TEXT        NOT NULL,
    camera_cues          JSONB       NOT NULL DEFAULT '[]'::jsonb,
    duration_sec         SMALLINT    NOT NULL CHECK (duration_sec BETWEEN 10 AND 120),
    highlight_priorities JSONB       NOT NULL DEFAULT '[]'::jsonb,
    regeneration_count   SMALLINT    NOT NULL DEFAULT 0 CHECK (regeneration_count BETWEEN 0 AND 3),
    provider             VARCHAR(40) NOT NULL DEFAULT 'browser_speech_synth',
    status               VARCHAR(20) NOT NULL DEFAULT 'ready'
                         CHECK (status IN ('pending', 'ready', 'failed')),
    created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (vehicle_id, language)
);

CREATE INDEX IF NOT EXISTS idx_vehicle_voiceovers_vehicle
    ON vehicle_voiceovers(vehicle_id);

DROP TRIGGER IF EXISTS trg_vehicle_voiceovers_updated_at ON vehicle_voiceovers;
CREATE TRIGGER trg_vehicle_voiceovers_updated_at BEFORE UPDATE ON vehicle_voiceovers
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
