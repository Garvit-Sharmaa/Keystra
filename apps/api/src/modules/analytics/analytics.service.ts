import { pool } from '../../config/database';
import { getRankForXp } from '@keystra/shared';

export async function getDashboardData(userId: string) {
  const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);

  const [statsResult, historyResult] = await Promise.all([
    // Canonical XP & level from users; aggregate counters from user_statistics; active streak from user_streaks
    pool.query(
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
    ),
    // Last 30 sessions for WPM progression chart
    pool.query(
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
    ),
  ]);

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
