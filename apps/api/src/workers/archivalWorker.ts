
import { pool }   from '../config/database';
import { logger } from '../utils/logger';
import type { ArchivalJobPayload } from '../config/bullmq';

/**
 * Nulls out keystroke_payload on sessions older than `olderThanDays` days.
 * Data is already aggregated into weak_keys — the raw payload is no longer
 * needed and keeping it inflates the typing_sessions table over time.
 *
 * Idempotent — safe to call multiple times; the WHERE clause prevents
 * already-archived rows from being touched again.
 */
export async function processArchival(olderThanDays: number): Promise<void> {
  const safeDays = Math.max(1, Math.floor(olderThanDays));
  const { rowCount } = await pool.query(
    `UPDATE typing_sessions
     SET    keystroke_payload = NULL,
            payload_archived  = true
     WHERE  payload_archived  = false
       AND  keystroke_payload IS NOT NULL
       AND  completed_at < NOW() - make_interval(days => $1)
     RETURNING id`,
    [safeDays],
  );

  // Prune expired / old-revoked refresh tokens (safe if migration 012 hasn't run yet)
  let prunedTokens = 0;
  try {
    const tokenRes = await pool.query(
      `DELETE FROM refresh_tokens
        WHERE expires_at < NOW() - INTERVAL '7 days'
           OR (revoked_at IS NOT NULL AND revoked_at < NOW() - INTERVAL '7 days')`,
    );
    prunedTokens = tokenRes.rowCount ?? 0;
  } catch (err: any) {
    if (err?.code !== '42P01') {
      logger.warn({ err }, 'refresh_tokens cleanup failed (non-fatal)');
    }
  }

  logger.info({ archivedCount: rowCount, prunedTokens, olderThanDays: safeDays }, 'Archival complete');
}


/* ═══════════════════════════════════════════════════════════════════════════
   === BACKUP: OLD BULLMQ ===
   BullMQ Worker consumer that polled Redis for archival jobs.
   Disabled in Phase 5 — no longer started from server.ts.
   To revert: uncomment this block, re-enable the Queue instances in
   bullmq.ts (COMPATIBILITY SHIM), and restore the imports in server.ts.
   ═══════════════════════════════════════════════════════════════════════════

import { Worker, Job } from 'bullmq';
import { redis } from '../config/redis';
import { QUEUES } from '../config/bullmq';

async function processArchivalJob(job: Job<ArchivalJobPayload>): Promise<void> {
  const { olderThanDays } = job.data;
  await processArchival(olderThanDays);
}

export function startArchivalWorker(): Worker {
  const worker = new Worker<ArchivalJobPayload>(
    QUEUES.ARCHIVAL,
    processArchivalJob,
    { connection: redis, concurrency: 1, stalledInterval: 300000 },
  );
  worker.on('failed', (job, err) =>
    logger.error({ jobId: job?.id, err }, 'archivalWorker failed'),
  );
  logger.info('archivalWorker started');
  return worker;
}

   === END BACKUP: OLD BULLMQ ===
   ═══════════════════════════════════════════════════════════════════════════ */
