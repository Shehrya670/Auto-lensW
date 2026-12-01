-- ============================================================================
-- 003 — Buyer dashboard support
--   * Dealers' written reply to an enquiry (shown to the buyer).
--   * Index for listing a buyer's saved cars newest-first.
-- ============================================================================

ALTER TABLE enquiries ADD COLUMN IF NOT EXISTS dealer_response TEXT;
ALTER TABLE enquiries ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_saved_cars_user ON saved_cars(user_id, created_at DESC);
