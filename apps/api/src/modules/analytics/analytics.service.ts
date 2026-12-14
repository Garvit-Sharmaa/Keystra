import { pool } from '../../config/database';
import { getRankForXp } from '@keystra/shared';

export async function getDashboardData(userId: string) {
  const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);

  let statsResult;
  try {
    statsResult = await pool.query(
      `SELECT COALESCE(us.total_sessions, 0)  AS total_sessions,
              COALESCE(us.avg_wpm, 0)         AS avg_wpm,
              COALESCE(us.best_wpm, 0)        AS best_wpm,
              COALESCE(us.avg_raw_wpm, 0)     AS avg_raw_wpm,
              COALESCE(us.avg_accuracy, 0)    AS avg_accuracy,
              COALESCE(us.avg_consistency, 0) AS avg_consistency,
              COALESCE(us.total_time_ms, 0)   AS total_time_ms,
              us.last_activity_at,
              COALESCE(u.xp, 0)               AS xp,
              COALESCE(u.level, 1)            AS level,
              CASE
                WHEN st.last_active_date >= ((NOW() AT TIME ZONE COALESCE(NULLIF(st.timezone, ''), 'UTC'))::date - 1)
                  THEN COALESCE(st.current_streak, 0)
                WHEN COALESCE(st.streak_freezes, 0) > 0
                  AND st.last_active_date >= ((NOW() AT TIME ZONE COALESCE(NULLIF(st.timezone, ''), 'UTC'))::date - 2)
                  THEN COALESCE(st.current_streak, 0)
                ELSE 0
              END AS active_streak_days
       FROM users u
       LEFT JOIN user_statistics us ON us.user_id = u.id
       LEFT JOIN user_streaks    st ON st.user_id = u.id
       WHERE u.id = $1`,
      [userId],
    );
  } catch (err: any) {
    if (err?.code !== '42703') throw err;
    statsResult = await pool.query(
      `SELECT COALESCE(us.total_sessions, 0)  AS total_sessions,
              COALESCE(us.avg_wpm, 0)         AS avg_wpm,
              COALESCE(us.best_wpm, 0)        AS best_wpm,
              COALESCE(us.avg_raw_wpm, 0)     AS avg_raw_wpm,
              COALESCE(us.avg_accuracy, 0)    AS avg_accuracy,
              COALESCE(us.avg_consistency, 0) AS avg_consistency,
              COALESCE(us.total_time_ms, 0)   AS total_time_ms,
              us.last_activity_at,
              COALESCE(u.xp, 0)               AS xp,
              COALESCE(u.level, 1)            AS level,
              CASE
                WHEN st.last_active_date >= $2::date THEN COALESCE(st.current_streak, 0)
                ELSE 0
              END AS active_streak_days
       FROM users u
       LEFT JOIN user_statistics us ON us.user_id = u.id
       LEFT JOIN user_streaks    st ON st.user_id = u.id
       WHERE u.id = $1`,
      [userId, yesterday],
    );
  }

  const historyResult = await pool.query(
      `SELECT
         ROW_NUMBER() OVER (ORDER BY completed_at ASC) AS session_index,
         wpm, accuracy, completed_at
       FROM (
         SELECT wpm, accuracy, completed_at
         FROM typing_sessions
         WHERE user_id = $1 AND is_flagged = false
         ORDER BY completed_at DESC
         LIMIT 30
       ) sub
       ORDER BY completed_at ASC`,
      [userId],
    );

  const stats = statsResult.rows[0] ?? {
    total_sessions: 0, avg_wpm: 0, best_wpm: 0, avg_raw_wpm: 0,
    avg_accuracy: 0, avg_consistency: 0, total_time_ms: 0,
    active_streak_days: 0, xp: 0, level: 1,
  };

  const xp = Number(stats.xp ?? 0);

  return {
    stats: {
      totalSessions:  Number(stats.total_sessions ?? 0),
      avgWpm:         Math.round(Number(stats.avg_wpm ?? 0)),
      bestWpm:        Number(stats.best_wpm ?? 0),
      avgRawWpm:      Math.round(Number(stats.avg_raw_wpm ?? 0)),
      avgAccuracy:    Math.round(Number(stats.avg_accuracy ?? 0) * 10) / 10,
      avgConsistency: Math.round(Number(stats.avg_consistency ?? 0)),
      totalTimeMs:    Number(stats.total_time_ms ?? 0),
      streakDays:     Number(stats.active_streak_days ?? 0),
      xp,
      level:          Number(stats.level ?? 1),
      rank:           getRankForXp(xp),
    },
    wpmHistory: historyResult.rows.map((r) => ({
      sessionIndex: Number(r.session_index),
      wpm:          Number(r.wpm),
      accuracy:     Math.round(Number(r.accuracy)),
      completedAt:  r.completed_at,
    })),
  };
}

export async function getWeakKeys(userId: string) {
  const { rows } = await pool.query(
    `SELECT key_char, error_rate, avg_latency_ms, total_count AS sample_count
     FROM weak_keys
     WHERE user_id = $1
     ORDER BY error_rate DESC`,
    [userId],
  );

  return rows.map((r) => ({
    keyChar:       r.key_char as string,
    errorRate:     parseFloat(r.error_rate),
    avgLatencyMs:  parseFloat(r.avg_latency_ms),
    sampleCount:   r.sample_count,
  }));
}

export async function getUserAchievements(userId: string) {
  const { rows } = await pool.query<{
    id: string;
    slug: string;
    name: string;
    description: string;
    xp_reward: number;
    condition_json: { type: string; threshold: number };
    unlocked_at: Date | null;
  }>(
    `SELECT a.id, a.slug, a.name, a.description, a.xp_reward, a.condition_json,
            ua.unlocked_at
       FROM achievements a
  LEFT JOIN user_achievements ua
         ON ua.achievement_id = a.id AND ua.user_id = $1
   ORDER BY (ua.unlocked_at IS NULL) ASC, a.xp_reward ASC, a.slug ASC`,
    [userId],
  );

  return rows.map((r) => ({
    id:          r.id,
    slug:        r.slug,
    name:        r.name,
    description: r.description,
    xpReward:    r.xp_reward,
    condition:   r.condition_json,
    unlocked:    r.unlocked_at !== null,
    unlockedAt:  r.unlocked_at ? r.unlocked_at.toISOString() : null,
  }));
}

export async function getLeaderboard(
  period: 'all' | 'daily',
  metric: 'wpm' | 'xp',
  currentUserId?: string,
) {
  if (metric === 'xp') {
    const { rows } = await pool.query<{
      user_id: string; username: string; xp: number; level: number;
      best_wpm: number; avg_accuracy: string; total_sessions: number;
    }>(
      `SELECT u.id AS user_id, u.username, COALESCE(u.xp, 0) AS xp, COALESCE(u.level, 1) AS level,
              COALESCE(us.best_wpm, 0) AS best_wpm,
              COALESCE(us.avg_accuracy, 0) AS avg_accuracy,
              COALESCE(us.total_sessions, 0) AS total_sessions
         FROM users u
    LEFT JOIN user_statistics us ON us.user_id = u.id
        WHERE u.is_active = true
     ORDER BY u.xp DESC, COALESCE(us.best_wpm, 0) DESC
        LIMIT 50`,
    );

    return rows.map((r, idx) => ({
      position:      idx + 1,
      userId:        r.user_id,
      username:      r.username,
      wpm:           Number(r.best_wpm ?? 0),
      accuracy:      Math.round(Number(r.avg_accuracy ?? 0)),
      xp:            Number(r.xp ?? 0),
      level:         Number(r.level ?? 1),
      tier:          getRankForXp(Number(r.xp ?? 0)),
      totalSessions: Number(r.total_sessions ?? 0),
      isCurrentUser: Boolean(currentUserId && r.user_id === currentUserId),
    }));
  }

  if (period === 'daily') {
    const { rows } = await pool.query<{
      user_id: string; username: string; wpm: number; accuracy: string;
      xp: number; level: number; total_sessions: number;
    }>(
      `WITH daily_best AS (
         SELECT DISTINCT ON (ts.user_id)
                ts.user_id, u.username, ts.wpm, ts.accuracy,
                COALESCE(u.xp, 0) AS xp, COALESCE(u.level, 1) AS level
           FROM typing_sessions ts
           JOIN users u ON u.id = ts.user_id
          WHERE ts.is_flagged = false
            AND u.is_active = true
            AND ts.completed_at >= CURRENT_DATE
       ORDER BY ts.user_id, ts.wpm DESC, ts.accuracy DESC
       ),
       daily_counts AS (
         SELECT user_id, COUNT(*)::int AS total_sessions
           FROM typing_sessions
          WHERE is_flagged = false AND completed_at >= CURRENT_DATE
       GROUP BY user_id
       )
       SELECT db.*, COALESCE(dc.total_sessions, 1) AS total_sessions
         FROM daily_best db
         LEFT JOIN daily_counts dc ON dc.user_id = db.user_id
     ORDER BY db.wpm DESC, db.accuracy DESC
        LIMIT 50`,
    );

    return rows.map((r, idx) => ({
      position:      idx + 1,
      userId:        r.user_id,
      username:      r.username,
      wpm:           Number(r.wpm),
      accuracy:      Math.round(Number(r.accuracy)),
      xp:            Number(r.xp ?? 0),
      level:         Number(r.level ?? 1),
      tier:          getRankForXp(Number(r.xp ?? 0)),
      totalSessions: Number(r.total_sessions ?? 1),
      isCurrentUser: Boolean(currentUserId && r.user_id === currentUserId),
    }));
  }

  // All-time WPM leaderboard
  const { rows } = await pool.query<{
    user_id: string; username: string; best_wpm: number; avg_accuracy: string;
    xp: number; level: number; total_sessions: number;
  }>(
    `SELECT u.id AS user_id, u.username, us.best_wpm, us.avg_accuracy,
            COALESCE(u.xp, 0) AS xp, COALESCE(u.level, 1) AS level,
            us.total_sessions
       FROM user_statistics us
       JOIN users u ON u.id = us.user_id
      WHERE u.is_active = true AND us.best_wpm > 0
   ORDER BY us.best_wpm DESC, us.avg_accuracy DESC
      LIMIT 50`,
  );

  return rows.map((r, idx) => ({
    position:      idx + 1,
    userId:        r.user_id,
    username:      r.username,
    wpm:           Number(r.best_wpm),
    accuracy:      Math.round(Number(r.avg_accuracy)),
    xp:            Number(r.xp ?? 0),
    level:         Number(r.level ?? 1),
    tier:          getRankForXp(Number(r.xp ?? 0)),
    totalSessions: Number(r.total_sessions),
    isCurrentUser: Boolean(currentUserId && r.user_id === currentUserId),
  }));
}

const DAILY_POOL = [
  'velocity', 'rhythm', 'precision', 'keyboard', 'focus', 'pattern', 'motion', 'fluent',
  'cascade', 'balance', 'horizon', 'signal', 'vector', 'method', 'system', 'crystal',
  'anchor', 'bridge', 'sprint', 'steady', 'stride', 'pulse', 'craft', 'spark', 'clarity',
  'matrix', 'cipher', 'tempo', 'cadence', 'stream', 'voyage', 'summit', 'zenith', 'orbit',
  'kinetic', 'reflex', 'neural', 'syntax', 'logic', 'render', 'module', 'engine', 'buffer',
  'memory', 'thread', 'packet', 'stream', 'deploy', 'kernel', 'script', 'cursor', 'layout',
];

function seededRandom(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function getDailyChallenge(dateStr?: string) {
  const date = dateStr && /^\d{4}-\d{2}-\d{2}$/.test(dateStr)
    ? dateStr
    : new Date().toISOString().slice(0, 10);

  let hash = 2166136261;
  for (let i = 0; i < date.length; i++) {
    hash ^= date.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const rng = seededRandom(hash);
  const words: string[] = [];
  for (let i = 0; i < 35; i++) {
    words.push(DAILY_POOL[Math.floor(rng() * DAILY_POOL.length)]!);
  }

  return {
    date,
    challengeId: `daily-${date}`,
    words,
    wordCount: words.length,
  };
}
