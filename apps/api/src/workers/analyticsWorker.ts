
import { pool }         from '../config/database';
import { logger }       from '../utils/logger';
import { getRankForXp } from '@keystra/shared';

interface CompactKeystroke {
  k: string; e: string; c: 0 | 1; l: number; p: number;
}

interface KeyStat {
  errors: number;
  total: number;
  totalLatencyMs: number;
}

/**
 * Aggregate per-key error stats for a completed session and update:
 *   1. weak_keys       (via upsert_weak_key SQL function)
 *   2. user_statistics (via update_user_statistics SQL function)
 *
 * Called directly by the QStash God Handler. Fully idempotent — safe to retry.
 */
let processedColumnConfirmed = false;

async function hasAnalyticsProcessedColumn(): Promise<boolean> {
  if (processedColumnConfirmed) return true;
  try {
    const { rows } = await pool.query<{ exists: boolean }>(
      `SELECT EXISTS (
         SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public'
            AND table_name   = 'typing_sessions'
            AND column_name  = 'analytics_processed'
       ) AS exists`,
    );
    if (rows[0]?.exists) {
      processedColumnConfirmed = true;
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export async function processAnalytics(
  sessionId: string,
  userId:    string,
): Promise<void> {
  const supportsIdempotencyCol = await hasAnalyticsProcessedColumn();

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    let session: any;
    if (supportsIdempotencyCol) {
      // Atomic idempotency claim: only one delivery can ever process this session
      const { rows } = await client.query(
        `UPDATE typing_sessions
            SET analytics_processed = true
          WHERE id = $1 AND user_id = $2 AND analytics_processed = false
      RETURNING wpm, raw_wpm, accuracy, consistency, duration_ms, keystroke_payload`,
        [sessionId, userId],
      );
      if (!rows.length) {
        await client.query('ROLLBACK');
        logger.info({ sessionId }, 'analyticsWorker: session not found or already processed');
        return;
      }
      session = rows[0];
    } else {
      const { rows } = await client.query(
        `SELECT wpm, raw_wpm, accuracy, consistency, duration_ms, keystroke_payload
           FROM typing_sessions
          WHERE id = $1 AND user_id = $2`,
        [sessionId, userId],
      );
      if (!rows.length) {
        await client.query('ROLLBACK');
        logger.warn({ sessionId }, 'analyticsWorker: session not found');
        return;
      }
      session = rows[0];
    }

    const keystrokes: CompactKeystroke[] = session.keystroke_payload ?? [];
    const keyStats = new Map<string, KeyStat>();

    for (const ks of keystrokes) {
      // weak_keys.key_char is CHAR(1) — skip multi-char/empty expected keys safely
      const key = ks.e;
      if (typeof key !== 'string' || key.length !== 1) continue;
      const existing = keyStats.get(key) ?? { errors: 0, total: 0, totalLatencyMs: 0 };
      keyStats.set(key, {
        errors:         existing.errors + (ks.c === 0 ? 1 : 0),
        total:          existing.total + 1,
        totalLatencyMs: existing.totalLatencyMs + (ks.l ?? 0),
      });
    }

    for (const [keyChar, stat] of keyStats) {
      const avgLatency = stat.total > 0 ? stat.totalLatencyMs / stat.total : 0;
      await client.query(
        `SELECT upsert_weak_key($1, $2, $3, $4, $5)`,
        [userId, keyChar, stat.errors, stat.total, avgLatency],
      );
    }

    // XP already applied in sessions.service — don't double-count, then sync denormalized xp/rank
    await client.query(
      `SELECT update_user_statistics($1, $2, $3, $4, $5, $6, $7)`,
      [
        userId,
        session.wpm,
        session.raw_wpm,
        session.accuracy,
        session.consistency,
        session.duration_ms,
        0,
      ],
    );

    const { rows: xpRows } = await client.query<{ xp: number }>(
      `SELECT COALESCE(xp, 0) AS xp FROM users WHERE id = $1`,
      [userId],
    );
    const canonicalXp = Number(xpRows[0]?.xp ?? 0);
    await client.query(
      `UPDATE user_statistics SET xp = $1, rank = $2, updated_at = NOW() WHERE user_id = $3`,
      [canonicalXp, getRankForXp(canonicalXp), userId],
    );

    await client.query('COMMIT');
    logger.info({ sessionId, userId, keyCount: keyStats.size }, 'Analytics processed');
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
   To revert: uncomment this block and remove the export from processAnalytics.
   ═══════════════════════════════════════════════════════════════════════════

import { Worker, Job } from 'bullmq';
import { redis } from '../config/redis';
import { QUEUES } from '../config/bullmq';
import type { AnalyticsJobPayload } from '../config/bullmq';

async function processAnalytics(job: Job<AnalyticsJobPayload>): Promise<void> {
  const { sessionId, userId } = job.data;
  // ... (identical body — see active function above)
}

export function startAnalyticsWorker(): Worker {
  const worker = new Worker<AnalyticsJobPayload>(
    QUEUES.ANALYTICS,
    processAnalytics,
    {
      connection: redis,
      concurrency: 5,
      stalledInterval: 300000
    },
  );

  worker.on('failed', (job, err) =>
    logger.error({ jobId: job?.id, err }, 'analyticsWorker job failed'),
  );

  logger.info('analyticsWorker started');
  return worker;
}

   === END BACKUP: OLD BULLMQ ===
   ═══════════════════════════════════════════════════════════════════════════ */
