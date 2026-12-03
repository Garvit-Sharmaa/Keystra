
import { Client }              from '@upstash/qstash';
import { env }                 from './env';
import { logger }              from '../utils/logger';
import { processAnalytics }    from '../workers/analyticsWorker';
import { processStreak }       from '../workers/streakWorker';
import { processAchievements } from '../workers/achievementWorker';

/* === BACKUP: OLD BULLMQ — Queue instances silenced in Phase 5 ===============
   These imports were only needed to instantiate the four Queue objects below.
   Removing them kills the four persistent Redis connections that were
   showing up as 'bull:archival', 'bull:analytics', etc. in Upstash monitor.
   To revert: uncomment these two lines + the Queue instances block below.

import { Queue }   from 'bullmq';
import { redis }   from './redis';
=== END BACKUP ================================================================ */

// ════════════════════════════════════════════════════════════════════════════
// COMPATIBILITY SHIM — import boundary for archivalWorker.ts.
//
// archivalWorker.ts still imports QUEUES and ArchivalJobPayload from this
// module. Those imports must remain live so the file compiles cleanly even
// though startArchivalWorker() is now disabled. If archivalWorker.ts is
// eventually deleted, this entire shim can be removed too.
// ════════════════════════════════════════════════════════════════════════════

export const QUEUES = {
  ANALYTICS:    'analytics',
  ACHIEVEMENTS: 'achievements',
  STREAKS:      'streaks',
  ARCHIVAL:     'archival',
} as const;

// Type-only re-exports — zero runtime cost.
export interface AnalyticsJobPayload    { sessionId: string; userId: string; }
export interface AchievementJobPayload  { userId: string; sessionId: string; wpm: number; accuracy: number; }
export interface StreakJobPayload        { userId: string; }
export interface ArchivalJobPayload     { olderThanDays: number; }

/* === BACKUP: OLD BULLMQ — Queue instances silenced in Phase 5 ===============
   Each `new Queue(...)` call opens a persistent Redis connection that BullMQ
   uses for polling (BRPOP). All four appeared in Upstash Redis monitor.
   The four session queues were already unused; archivalQueue was the last
   active one — silenced here as the final step of the migration.
   To revert: uncomment the opts block + all four Queue lines,
   then also restore the `import { Queue }` and `import { redis }` above.

const _defaultQueueOpts = {
  connection: redis,
  defaultJobOptions: {
    attempts:    3,
    backoff:     { type: 'exponential' as const, delay: 2000 },
    removeOnComplete: { count: 100 },
    removeOnFail:     { count: 500 },
  },
};
export const analyticsQueue    = new Queue(QUEUES.ANALYTICS,    _defaultQueueOpts);
export const achievementsQueue = new Queue(QUEUES.ACHIEVEMENTS,  _defaultQueueOpts);
export const streaksQueue      = new Queue(QUEUES.STREAKS,       _defaultQueueOpts);
export const archivalQueue     = new Queue(QUEUES.ARCHIVAL,      _defaultQueueOpts);
=== END BACKUP ================================================================ */



// We don't initialise at module load so that local dev without QSTASH_TOKEN
// still boots successfully (workers haven't been removed yet in Phase 1).
function getQStashClient(): Client {
  if (!env.QSTASH_TOKEN) {
    throw new Error(
      '[QStash] QSTASH_TOKEN is not set. ' +
      'Add it to your .env file (get it from console.upstash.com/qstash).',
    );
  }
  return new Client({ token: env.QSTASH_TOKEN });
}

// This is the single contract between the producer (here) and the
// God Handler consumer (Phase 3: /api/webhooks/process-session).
export interface SessionWebhookPayload {
  sessionId: string;
  userId:    string;
  wpm:       number;
  accuracy:  number;
}

/**
 * Fire-and-forget: push a single JSON webhook to QStash.
 * QStash will POST it to our /api/webhooks/process-session endpoint,
 * with automatic retries (3 attempts, exponential back-off) on non-2xx.
 *
 * The God Handler (Phase 3) then fans out to the three pure-function
 * workers concurrently via Promise.all — same execution, zero idle polling.
 */
export async function dispatchSessionJobs(
  sessionId: string,
  userId:    string,
  wpm:       number,
  accuracy:  number,
): Promise<void> {
  const roundedWpm      = Math.round(wpm);
  const roundedAccuracy = Math.round(accuracy);

  if (!env.PUBLIC_API_URL || !env.QSTASH_TOKEN) {
    // Local dev fallback: run workers in-process asynchronously so analytics,
    // weak keys, streaks, and achievements still work without QStash!
    logger.info(
      { sessionId, userId },
      '[Workers] QStash not configured — executing post-session workers in-process',
    );
    setImmediate(() => {
      Promise.all([
        processAnalytics(sessionId, userId),
        processStreak(userId),
      ])
        .then(() => processAchievements(userId, roundedWpm, roundedAccuracy))
        .catch((err) => {
          logger.error({ err, sessionId, userId }, '[Workers] In-process worker execution failed');
        });
    });
    return;
  }

  const baseUrl    = env.PUBLIC_API_URL.replace(/\/+$/, '');
  const webhookUrl = `${baseUrl}/api/webhooks/process-session`;
  const payload: SessionWebhookPayload = {
    sessionId,
    userId,
    wpm: roundedWpm,
    accuracy: roundedAccuracy,
  };

  logger.info({ sessionId, userId, webhookUrl }, '[QStash] Dispatching session webhook');

  const client = getQStashClient();

  await client.publishJSON({
    url:  webhookUrl,
    body: payload,
    retries: 3,
  });

  logger.info({ sessionId, userId }, '[QStash] Webhook dispatched successfully');
}


/* ═══════════════════════════════════════════════════════════════════════════
   === BACKUP: OLD BULLMQ ===
   The original BullMQ producer. Kept verbatim for instant rollback.
   To revert: uncomment this block and comment out the QStash section above.
   ═══════════════════════════════════════════════════════════════════════════

import { Queue, Worker, QueueOptions, WorkerOptions } from 'bullmq';
import { redis } from './redis';

export const QUEUES = {
  ANALYTICS:    'analytics',
  ACHIEVEMENTS: 'achievements',
  STREAKS:      'streaks',
  ARCHIVAL:     'archival',
} as const;

export interface AnalyticsJobPayload {
  sessionId: string;
  userId:    string;
}

export interface AchievementJobPayload {
  userId:    string;
  sessionId: string;
  wpm:       number;
  accuracy:  number;
}

export interface StreakJobPayload {
  userId: string;
}

export interface ArchivalJobPayload {
  olderThanDays: number;
}

const connection = redis;

const defaultQueueOpts: QueueOptions = {
  connection,
  defaultJobOptions: {
    attempts:    3,
    backoff:     { type: 'exponential', delay: 2000 },
    removeOnComplete: { count: 100 },
    removeOnFail:     { count: 500 },
  },
};

export const analyticsQueue    = new Queue(QUEUES.ANALYTICS,    defaultQueueOpts);
export const achievementsQueue = new Queue(QUEUES.ACHIEVEMENTS,  defaultQueueOpts);
export const streaksQueue      = new Queue(QUEUES.STREAKS,       defaultQueueOpts);
export const archivalQueue     = new Queue(QUEUES.ARCHIVAL,      defaultQueueOpts);

// Dispatch all post-session jobs (fan-out on USER_COMPLETED_SESSION)
export async function dispatchSessionJobs(
  sessionId: string,
  userId:    string,
  wpm:       number,
  accuracy:  number,
): Promise<void> {
  await Promise.all([
    analyticsQueue.add('process-session',
      { sessionId, userId } satisfies AnalyticsJobPayload,
      { priority: 1 },
    ),
    achievementsQueue.add('check-achievements',
      { userId, sessionId, wpm, accuracy } satisfies AchievementJobPayload,
      { priority: 2 },
    ),
    streaksQueue.add('update-streak',
      { userId } satisfies StreakJobPayload,
      { priority: 2 },
    ),
  ]);
}

   === END BACKUP: OLD BULLMQ ===
   ═══════════════════════════════════════════════════════════════════════════ */
