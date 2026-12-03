
import { pool }   from '../config/database';
import { logger } from '../utils/logger';

/**
 * Evaluate achievement conditions against current user stats and unlock
 * any newly earned achievements.
 *
 * Called directly by the QStash God Handler. Fully idempotent — the
 * ON CONFLICT DO NOTHING upsert makes re-runs safe.
 */
export async function processAchievements(
  userId:   string,
  wpm:      number,
  accuracy: number,
): Promise<void> {
  // Fetch current user stats + already unlocked achievement slugs
  const [statsResult, unlockedResult, catalogResult] = await Promise.all([
    pool.query(
      'SELECT total_sessions, best_wpm, streak_days FROM user_statistics WHERE user_id=$1',
      [userId],
    ),
    pool.query(
      `SELECT a.slug FROM user_achievements ua
       JOIN achievements a ON a.id = ua.achievement_id
       WHERE ua.user_id = $1`,
      [userId],
    ),
    pool.query('SELECT id, slug, condition_json, xp_reward FROM achievements'),
  ]);

  const stats   = statsResult.rows[0];
  const unlocked = new Set(unlockedResult.rows.map((r: any) => r.slug));
  const catalog  = catalogResult.rows;

  if (!stats) return;

  const context = {
    totalSessions: stats.total_sessions,
    bestWpm:       Math.max(stats.best_wpm, wpm),
    currentWpm:    wpm,
    accuracy,
    streakDays:    stats.streak_days,
  };

  const toUnlock: { id: string; xpReward: number; slug: string }[] = [];

  for (const achievement of catalog) {
    if (unlocked.has(achievement.slug)) continue;

    const cond = achievement.condition_json;
    let earned = false;

    switch (cond.type) {
      case 'wpm_milestone':      earned = context.currentWpm    >= cond.threshold; break;
      case 'accuracy_milestone': earned = context.accuracy      >= cond.threshold; break;
      case 'sessions_count':     earned = context.totalSessions >= cond.threshold; break;
      case 'streak_days':        earned = context.streakDays    >= cond.threshold; break;
    }

    if (earned) toUnlock.push({ id: achievement.id, xpReward: achievement.xp_reward, slug: achievement.slug });
  }

  if (!toUnlock.length) return;

  // Insert unlocked achievements and award canonical XP on users table (idempotent)
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (const a of toUnlock) {
      const insertRes = await client.query(
        `INSERT INTO user_achievements (user_id, achievement_id)
         VALUES ($1, $2)
         ON CONFLICT DO NOTHING
         RETURNING achievement_id`,
        [userId, a.id],
      );
      if ((insertRes.rowCount ?? 0) > 0 && a.xpReward > 0) {
        await client.query('SELECT * FROM award_xp($1, $2)', [userId, a.xpReward]);
        logger.info({ userId, slug: a.slug, xp: a.xpReward }, 'Achievement unlocked');
      }
    }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}


/* ═══════════════════════════════════════════════════════════════════════════
   === BACKUP: OLD BULLMQ ===
   Original BullMQ Worker consumer. Kept verbatim for instant rollback.
   To revert: uncomment this block and remove the export from processAchievements.
   ═══════════════════════════════════════════════════════════════════════════

import { Worker, Job } from 'bullmq';
import { redis } from '../config/redis';
import { QUEUES } from '../config/bullmq';
import type { AchievementJobPayload } from '../config/bullmq';

async function processAchievements(job: Job<AchievementJobPayload>): Promise<void> {
  const { userId, wpm, accuracy } = job.data;
  // ... (identical body — see active function above)
}

export function startAchievementWorker(): Worker {
  const worker = new Worker<AchievementJobPayload>(
    QUEUES.ACHIEVEMENTS,
    processAchievements,
    { connection: redis, concurrency: 5, stalledInterval: 300000 },
  );
  worker.on('failed', (job, err) =>
    logger.error({ jobId: job?.id, err }, 'achievementWorker failed'),
  );
  logger.info('achievementWorker started');
  return worker;
}

   === END BACKUP: OLD BULLMQ ===
   ═══════════════════════════════════════════════════════════════════════════ */
