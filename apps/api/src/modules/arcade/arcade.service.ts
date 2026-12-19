import { pool } from '../../config/database';
import { getRankForXp } from '@keystra/shared';
import { logger } from '../../utils/logger';

export type ArcadeGameId = 'terminal-breach' | 'cadence';
export type ArcadeRank   = 'S+' | 'S' | 'A' | 'B' | 'C';

export const ALLOWED_DIFFICULTIES_BY_GAME: Record<ArcadeGameId, readonly string[]> = {
  'terminal-breach': ['easy', 'normal', 'hard', 'insane'],
  'cadence':         ['chill', 'groove', 'flow', 'metronome'],
};

export interface ArcadeRunInput {
  gameId:       ArcadeGameId;
  difficulty:   string;
  score:        number;
  rank?:        ArcadeRank;
  stageReached: number;
  completed:    boolean;
  wpm:          number;
  accuracy:     number;
  maxCombo:     number;
  metadata?:    Record<string, unknown>;
}

const DIFFICULTY_XP_MULT: Record<string, number> = {
  // Terminal Breach
  easy:      1.0,
  normal:    1.25,
  hard:      1.55,
  insane:    2.0,
  // Cadence
  chill:     1.0,
  groove:    1.25,
  flow:      1.55,
  metronome: 2.0,
};

// Plausible upper score caps per difficulty multiplier to block blatant score spoofing
const MAX_SCORE_BY_DIFFICULTY: Record<string, number> = {
  easy:      80_000,
  normal:    120_000,
  hard:      180_000,
  insane:    280_000,
  chill:     80_000,
  groove:    120_000,
  flow:      180_000,
  metronome: 280_000,
};

/**
 * Server-authoritative rank calculation — never trust client-submitted rank.
 */
export function calculateArcadeRank(input: Pick<
  ArcadeRunInput,
  'gameId' | 'completed' | 'stageReached' | 'accuracy' | 'metadata'
>): ArcadeRank {
  const accuracy = Math.max(0, Math.min(100, input.accuracy));
  if (input.gameId === 'cadence') {
    const rawRhythm = typeof input.metadata?.rhythmScore === 'number'
      ? Math.max(0, Math.min(100, input.metadata.rhythmScore))
      : accuracy;
    const composite = rawRhythm * 0.65 + accuracy * 0.35;
    if (input.completed && composite >= 95) return 'S+';
    if (input.completed && composite >= 88) return 'S';
    if (composite >= 78) return 'A';
    if (composite >= 65) return 'B';
    return 'C';
  }

  // Terminal Breach
  const traceLeft = typeof input.metadata?.traceRemaining === 'number'
    ? Math.max(0, Math.min(100, input.metadata.traceRemaining))
    : 0;
  if (input.completed && accuracy >= 96 && traceLeft >= 35) return 'S+';
  if (input.completed && accuracy >= 92) return 'S';
  if (input.completed || (input.stageReached >= 4 && accuracy >= 88)) return 'A';
  if (input.stageReached >= 3) return 'B';
  return 'C';
}

/**
 * Server-authoritative XP formula for Arcade runs.
 * Clamped to prevent spoofing while rewarding skill, completion, and accuracy.
 */
export function calculateArcadeXp(input: Pick<
  ArcadeRunInput,
  'difficulty' | 'score' | 'stageReached' | 'completed' | 'accuracy'
>): number {
  const accuracy = Math.max(0, Math.min(100, input.accuracy));
  if (accuracy < 50 || input.score <= 0) return 0;

  const diffMult   = DIFFICULTY_XP_MULT[input.difficulty.toLowerCase()] ?? 1.0;
  const stageBonus = Math.min(5, Math.max(1, input.stageReached)) * 14;
  const scorePart  = Math.min(140, Math.floor(input.score / 250));
  const clearBonus = input.completed ? 45 : 0;
  const accFactor  = accuracy >= 95 ? 1.2 : accuracy >= 85 ? 1.0 : 0.75;

  return Math.min(350, Math.max(10, Math.round((stageBonus + scorePart + clearBonus) * diffMult * accFactor)));
}

function isMissingTableError(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: string }).code === '42P01';
}

export async function submitArcadeRun(userId: string, input: ArcadeRunInput) {
  const diffLower    = input.difficulty.toLowerCase();
  const maxStage     = input.gameId === 'terminal-breach' ? 5 : 3;
  const stageReached = Math.min(maxStage, Math.max(1, Math.round(input.stageReached)));
  const maxScore     = MAX_SCORE_BY_DIFFICULTY[diffLower] ?? 120_000;
  const clampedScore = Math.min(maxScore, Math.max(0, Math.round(input.score)));
  const clampedWpm   = Math.min(260, Math.max(0, Math.round(input.wpm)));
  const clampedAcc   = Math.min(100, Math.max(0, Number(input.accuracy.toFixed(2))));
  const serverRank   = calculateArcadeRank({
    gameId:       input.gameId,
    completed:    input.completed,
    stageReached,
    accuracy:     clampedAcc,
    metadata:     input.metadata,
  });

  const xpEarned = calculateArcadeXp({
    difficulty: diffLower,
    score:      clampedScore,
    stageReached,
    completed:  input.completed,
    accuracy:   clampedAcc,
  });

  let runId: string | null = null;
  let persisted = false;

  try {
    const insert = await pool.query<{ id: string }>(
      `INSERT INTO arcade_scores
         (user_id, game_id, difficulty, score, rank, stage_reached, completed, wpm, accuracy, max_combo, metadata_json, xp_earned)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12)
       RETURNING id`,
      [
        userId,
        input.gameId,
        diffLower,
        clampedScore,
        serverRank,
        stageReached,
        input.completed,
        clampedWpm,
        clampedAcc,
        Math.min(10_000, Math.max(0, Math.round(input.maxCombo))),
        JSON.stringify(input.metadata ?? {}),
        xpEarned,
      ],
    );
    runId = insert.rows[0]?.id ?? null;
    persisted = true;
  } catch (err) {
    if (!isMissingTableError(err)) throw err;
  }

  let newXp: number | undefined;
  let newLevel: number | undefined;
  let leveledUp = false;
  let newRank: string | undefined;

  if (xpEarned > 0) {
    try {
      const xpRes = await pool.query<{ new_xp: number; new_level: number; leveled_up: boolean }>(
        `SELECT new_xp, new_level, leveled_up FROM award_xp($1, $2)`,
        [userId, xpEarned],
      );
      if (xpRes.rows[0]) {
        newXp     = xpRes.rows[0].new_xp;
        newLevel  = xpRes.rows[0].new_level;
        leveledUp = xpRes.rows[0].leveled_up;
        newRank   = getRankForXp(newXp);
        // Upsert user_statistics denormalized xp/rank (handles users without a stats row yet)
        await pool.query(
          `INSERT INTO user_statistics (user_id, xp, rank)
           VALUES ($3, $1, $2)
           ON CONFLICT (user_id) DO UPDATE
             SET xp = EXCLUDED.xp, rank = EXCLUDED.rank, updated_at = NOW()`,
          [newXp, newRank, userId],
        );
      }
    } catch (err) {
      logger.warn({ err, userId }, 'Failed to award XP after arcade run');
    }
  }

  return {
    runId,
    persisted,
    rank: serverRank,
    xpEarned,
    newXp,
    newLevel,
    leveledUp,
    newRank,
  };
}

export interface ArcadeLeaderboardRow {
  position:      number;
  userId:        string;
  username:      string;
  score:         number;
  rank:          string;
  difficulty:    string;
  stageReached:  number;
  completed:     boolean;
  wpm:           number;
  accuracy:      number;
  maxCombo:      number;
  metadata:      Record<string, unknown>;
  createdAt:     string;
  isCurrentUser: boolean;
}

export async function getArcadeLeaderboard(
  gameId: ArcadeGameId,
  difficulty?: string,
  limit = 25,
  currentUserId?: string,
): Promise<ArcadeLeaderboardRow[]> {
  try {
    const params: unknown[] = [gameId];
    let diffClause = '';
    if (difficulty && difficulty !== 'all') {
      params.push(difficulty.toLowerCase());
      diffClause = `AND a.difficulty = $${params.length}`;
    }
    params.push(Math.min(50, Math.max(1, limit)));

    const res = await pool.query(
      `WITH ranked AS (
         SELECT DISTINCT ON (a.user_id)
                a.user_id,
                u.username,
                a.score,
                a.rank,
                a.difficulty,
                a.stage_reached,
                a.completed,
                a.wpm,
                a.accuracy,
                a.max_combo,
                a.metadata_json,
                a.created_at
         FROM arcade_scores a
         JOIN users u ON u.id = a.user_id
         WHERE a.game_id = $1 AND u.is_active = true ${diffClause}
         ORDER BY a.user_id, a.score DESC, a.created_at ASC
       )
       SELECT * FROM ranked
       ORDER BY score DESC, created_at ASC
       LIMIT $${params.length}`,
      params,
    );

    return res.rows.map((r, idx) => ({
      position:      idx + 1,
      userId:        r.user_id,
      username:      r.username,
      score:         Number(r.score),
      rank:          r.rank,
      difficulty:    r.difficulty,
      stageReached:  Number(r.stage_reached),
      completed:     Boolean(r.completed),
      wpm:           Number(r.wpm),
      accuracy:      Number(r.accuracy),
      maxCombo:      Number(r.max_combo),
      metadata:      (r.metadata_json ?? {}) as Record<string, unknown>,
      createdAt:     r.created_at,
      isCurrentUser: Boolean(currentUserId && r.user_id === currentUserId),
    }));
  } catch (err) {
    if (isMissingTableError(err)) return [];
    throw err;
  }
}

export async function getMyArcadeSummary(userId: string) {
  try {
    const [summaryRes, recentRes] = await Promise.all([
      pool.query(
        `SELECT
           game_id,
           MAX(score)                           AS best_score,
           MAX(stage_reached)                   AS highest_stage,
           MAX(wpm)                             AS best_wpm,
           MAX(max_combo)                       AS best_combo,
           COUNT(*)::int                        AS runs_played,
           COUNT(*) FILTER (WHERE completed)::int AS clears
         FROM arcade_scores
         WHERE user_id = $1
         GROUP BY game_id`,
        [userId],
      ),
      pool.query(
        `SELECT id, game_id, difficulty, score, rank, stage_reached, completed, wpm, accuracy, max_combo, metadata_json, xp_earned, created_at
         FROM arcade_scores
         WHERE user_id = $1
         ORDER BY created_at DESC
         LIMIT 12`,
        [userId],
      ),
    ]);

    const bestByGame: Record<string, {
      bestScore: number;
      highestStage: number;
      bestWpm: number;
      bestCombo: number;
      runsPlayed: number;
      clears: number;
    }> = {};

    for (const row of summaryRes.rows) {
      bestByGame[row.game_id] = {
        bestScore:    Number(row.best_score),
        highestStage: Number(row.highest_stage),
        bestWpm:      Number(row.best_wpm),
        bestCombo:    Number(row.best_combo),
        runsPlayed:   Number(row.runs_played),
        clears:       Number(row.clears),
      };
    }

    return {
      bestByGame,
      recentRuns: recentRes.rows.map((r) => ({
        id:           r.id,
        gameId:       r.game_id,
        difficulty:   r.difficulty,
        score:        Number(r.score),
        rank:         r.rank,
        stageReached: Number(r.stage_reached),
        completed:    Boolean(r.completed),
        wpm:          Number(r.wpm),
        accuracy:     Number(r.accuracy),
        maxCombo:     Number(r.max_combo),
        metadata:     (r.metadata_json ?? {}) as Record<string, unknown>,
        xpEarned:     Number(r.xp_earned),
        createdAt:    r.created_at,
      })),
    };
  } catch (err) {
    if (isMissingTableError(err)) {
      return { bestByGame: {}, recentRuns: [] };
    }
    throw err;
  }
}
