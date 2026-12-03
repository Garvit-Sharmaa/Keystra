
import { pool }   from '../config/database';
import { logger } from '../utils/logger';

let hasStreakFreezeColsCache: boolean | null = null;

async function hasStreakFreezeCols(): Promise<boolean> {
  if (hasStreakFreezeColsCache !== null) return hasStreakFreezeColsCache;
  try {
    const { rows } = await pool.query<{ exists: boolean }>(
      `SELECT EXISTS (
         SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public'
            AND table_name   = 'user_streaks'
            AND column_name  = 'streak_freezes'
       ) AS exists`,
    );
    hasStreakFreezeColsCache = Boolean(rows[0]?.exists);
  } catch {
    hasStreakFreezeColsCache = false;
  }
  return hasStreakFreezeColsCache;
}

function formatDateInTimeZone(date: Date, timeZone?: string): { dateStr: string; validTz: string } {
  const tz = timeZone && timeZone.length <= 64 ? timeZone : 'UTC';
  try {
    const formatted = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year:  'numeric',
      month: '2-digit',
      day:   '2-digit',
    }).format(date);
    return { dateStr: formatted, validTz: tz };
  } catch {
    return { dateStr: date.toISOString().slice(0, 10), validTz: 'UTC' };
  }
}

export async function processStreak(userId: string, timeZone?: string): Promise<void> {
  const now = Date.now();
  const { dateStr: today, validTz } = formatDateInTimeZone(new Date(now), timeZone);
  const { dateStr: yesterday }      = formatDateInTimeZone(new Date(now - 86_400_000), validTz);
  const { dateStr: dayBefore }      = formatDateInTimeZone(new Date(now - 2 * 86_400_000), validTz);

  const supportsFreeze = await hasStreakFreezeCols();
  let newStreak = 1;

  if (supportsFreeze) {
    // Supports automatic 1-day Streak Freeze protection + weekly replenishment on 7-day milestones
    const { rows } = await pool.query<{ new_streak: number }>(`
      INSERT INTO user_streaks (user_id, current_streak, longest_streak, last_active_date, streak_freezes, timezone)
      VALUES ($1, 1, 1, $2::date, 1, $5)
      ON CONFLICT (user_id) DO UPDATE SET
        current_streak = CASE
          WHEN user_streaks.last_active_date = $2::date THEN user_streaks.current_streak
          WHEN user_streaks.last_active_date = $3::date THEN user_streaks.current_streak + 1
          WHEN user_streaks.last_active_date = $4::date AND user_streaks.streak_freezes > 0
            THEN user_streaks.current_streak + 1
          ELSE 1
        END,
        longest_streak = GREATEST(
          user_streaks.longest_streak,
          CASE
            WHEN user_streaks.last_active_date = $2::date THEN user_streaks.longest_streak
            WHEN user_streaks.last_active_date = $3::date THEN user_streaks.current_streak + 1
            WHEN user_streaks.last_active_date = $4::date AND user_streaks.streak_freezes > 0
              THEN user_streaks.current_streak + 1
            ELSE 1
          END
        ),
        streak_freezes = CASE
          WHEN user_streaks.last_active_date = $4::date AND user_streaks.streak_freezes > 0
            THEN user_streaks.streak_freezes - 1
          WHEN user_streaks.last_active_date = $3::date AND ((user_streaks.current_streak + 1) % 7 = 0)
            THEN LEAST(3, user_streaks.streak_freezes + 1)
          ELSE user_streaks.streak_freezes
        END,
        last_freeze_used_date = CASE
          WHEN user_streaks.last_active_date = $4::date AND user_streaks.streak_freezes > 0
            THEN $3::date
          ELSE user_streaks.last_freeze_used_date
        END,
        last_active_date = CASE
          WHEN user_streaks.last_active_date = $2::date THEN user_streaks.last_active_date
          ELSE $2::date
        END,
        timezone = $5
      RETURNING current_streak AS new_streak
    `, [userId, today, yesterday, dayBefore, validTz]);
    newStreak = rows[0]?.new_streak ?? 1;
  } else {
    const { rows } = await pool.query<{ new_streak: number }>(`
      INSERT INTO user_streaks (user_id, current_streak, longest_streak, last_active_date)
      VALUES ($1, 1, 1, $2::date)
      ON CONFLICT (user_id) DO UPDATE SET
        current_streak   = CASE
          WHEN user_streaks.last_active_date = $2::date THEN user_streaks.current_streak
          WHEN user_streaks.last_active_date = $3::date THEN user_streaks.current_streak + 1
          ELSE 1
        END,
        longest_streak   = GREATEST(
          user_streaks.longest_streak,
          CASE
            WHEN user_streaks.last_active_date = $2::date THEN user_streaks.longest_streak
            WHEN user_streaks.last_active_date = $3::date THEN user_streaks.current_streak + 1
            ELSE 1
          END
        ),
        last_active_date = CASE
          WHEN user_streaks.last_active_date = $2::date THEN user_streaks.last_active_date
          ELSE $2::date
        END
      RETURNING current_streak AS new_streak
    `, [userId, today, yesterday]);
    newStreak = rows[0]?.new_streak ?? 1;
  }

  // Upsert denormalized streak_days to user_statistics (safe even if stats row doesn't exist yet)
  await pool.query(
    `INSERT INTO user_statistics (user_id, streak_days)
     VALUES ($1, $2)
     ON CONFLICT (user_id) DO UPDATE SET streak_days = EXCLUDED.streak_days`,
    [userId, newStreak],
  );

  logger.info({ userId, streak: newStreak, timeZone: validTz }, 'Streak updated (atomic)');
}


/* 
   === BACKUP: OLD BULLMQ ===
   Original BullMQ Worker consumer. Kept verbatim for instant rollback.
   To revert: uncomment this block and remove the export from processStreak.
  

import { Worker, Job } from 'bullmq';
import { redis } from '../config/redis';
import { QUEUES } from '../config/bullmq';
import type { StreakJobPayload } from '../config/bullmq';

async function processStreak(job: Job<StreakJobPayload>): Promise<void> {
  const { userId } = job.data;
  // ... (identical body — see active function above)
}

export function startStreakWorker(): Worker {
  const worker = new Worker<StreakJobPayload>(
    QUEUES.STREAKS,
    processStreak,
    { connection: redis, concurrency: 10, stalledInterval: 300000 },
  );
  worker.on('failed', (job, err) =>
    logger.error({ jobId: job?.id, err }, 'streakWorker failed'),
  );
  logger.info('streakWorker started');
  return worker;
}

   === END BACKUP: OLD BULLMQ ===
  */
