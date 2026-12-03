-- ============================================================
-- Migration 012: Stateful Refresh Tokens & Streak Protection
--
--   1. refresh_tokens: server-side token rotation, reuse detection,
--      and explicit logout revocation.
--   2. user_streaks: local timezone tracking + weekly streak freeze.
-- ============================================================

CREATE TABLE IF NOT EXISTS refresh_tokens (
  jti         UUID        PRIMARY KEY,
  user_id     UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash  VARCHAR(64) NOT NULL,
  expires_at  TIMESTAMPTZ NOT NULL,
  revoked_at  TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_refresh_tokens_user_active
  ON refresh_tokens (user_id)
  WHERE revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_refresh_tokens_expires
  ON refresh_tokens (expires_at);

ALTER TABLE user_streaks
  ADD COLUMN IF NOT EXISTS streak_freezes        INTEGER     NOT NULL DEFAULT 1 CHECK (streak_freezes >= 0 AND streak_freezes <= 3),
  ADD COLUMN IF NOT EXISTS last_freeze_used_date DATE,
  ADD COLUMN IF NOT EXISTS timezone              VARCHAR(64) NOT NULL DEFAULT 'UTC';
