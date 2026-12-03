-- ============================================================
-- Migration 011: Fix SQL functions & add analytics idempotency
--
-- Safe to run on existing databases where 003/004 already ran:
--   1. Adds typing_sessions.analytics_processed for idempotent retries.
--   2. Replaces update_user_statistics() with atomic row-locked update.
--   3. Replaces upsert_weak_key() so initial INSERT computes error_rate
--      and DO UPDATE uses COALESCE(..., 0).
-- ============================================================

ALTER TABLE typing_sessions
  ADD COLUMN IF NOT EXISTS analytics_processed BOOLEAN NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION update_user_statistics(
  p_user_id      UUID,
  p_wpm          SMALLINT,
  p_raw_wpm      SMALLINT,
  p_accuracy     NUMERIC,
  p_consistency  NUMERIC,
  p_duration_ms  INTEGER,
  p_xp_gained    INTEGER
) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO user_statistics (user_id) VALUES (p_user_id)
  ON CONFLICT (user_id) DO NOTHING;

  UPDATE user_statistics SET
    avg_wpm          = (avg_wpm     * total_sessions + p_wpm)         / (total_sessions + 1),
    avg_raw_wpm      = (avg_raw_wpm * total_sessions + p_raw_wpm)     / (total_sessions + 1),
    avg_accuracy     = (avg_accuracy * total_sessions + p_accuracy)   / (total_sessions + 1),
    avg_consistency  = (avg_consistency * total_sessions + p_consistency) / (total_sessions + 1),
    total_sessions   = total_sessions + 1,
    total_time_ms    = total_time_ms  + p_duration_ms,
    best_wpm         = GREATEST(best_wpm, p_wpm),
    xp               = xp + p_xp_gained,
    last_activity_at = NOW()
  WHERE user_id = p_user_id;
END;
$$;

CREATE OR REPLACE FUNCTION upsert_weak_key(
  p_user_id      UUID,
  p_key_char     CHAR(1),
  p_new_errors   INTEGER,
  p_new_total    INTEGER,
  p_new_latency  NUMERIC
) RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE
  v_alpha CONSTANT NUMERIC := 0.2;
BEGIN
  INSERT INTO weak_keys (user_id, key_char, error_count, total_count, error_rate, avg_latency_ms)
  VALUES (
    p_user_id,
    p_key_char,
    p_new_errors,
    p_new_total,
    COALESCE(p_new_errors::NUMERIC / NULLIF(p_new_total, 0), 0),
    p_new_latency
  )
  ON CONFLICT (user_id, key_char) DO UPDATE SET
    error_count    = weak_keys.error_count + p_new_errors,
    total_count    = weak_keys.total_count + p_new_total,
    error_rate     = COALESCE(
                       (weak_keys.error_count + p_new_errors)::NUMERIC
                       / NULLIF(weak_keys.total_count + p_new_total, 0),
                       0
                     ),
    avg_latency_ms = v_alpha * p_new_latency
                   + (1 - v_alpha) * weak_keys.avg_latency_ms,
    last_updated   = NOW();
END;
$$;
