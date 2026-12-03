-- ============================================================
-- Migration 013: Keystra Arcade Scores & Leaderboards
--
-- Stores completed/attempted runs for Terminal Breach, Cadence,
-- and future arcade games with JSONB metadata (selected languages,
-- track/BPM, average beat offset, etc.).
-- ============================================================

CREATE TABLE IF NOT EXISTS arcade_scores (
  id             UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        UUID          NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  game_id        VARCHAR(32)   NOT NULL,
  difficulty     VARCHAR(24)   NOT NULL,
  score          INTEGER       NOT NULL CHECK (score >= 0),
  rank           VARCHAR(8)    NOT NULL DEFAULT 'C',
  stage_reached  SMALLINT      NOT NULL DEFAULT 1 CHECK (stage_reached >= 1),
  completed      BOOLEAN       NOT NULL DEFAULT FALSE,
  wpm            SMALLINT      NOT NULL DEFAULT 0 CHECK (wpm >= 0 AND wpm <= 350),
  accuracy       NUMERIC(5, 2) NOT NULL DEFAULT 0 CHECK (accuracy >= 0 AND accuracy <= 100),
  max_combo      INTEGER       NOT NULL DEFAULT 0 CHECK (max_combo >= 0),
  metadata_json  JSONB         NOT NULL DEFAULT '{}'::jsonb,
  xp_earned      INTEGER       NOT NULL DEFAULT 0 CHECK (xp_earned >= 0),
  created_at     TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_arcade_scores_leaderboard
  ON arcade_scores (game_id, score DESC, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_arcade_scores_user_game
  ON arcade_scores (user_id, game_id, created_at DESC);
