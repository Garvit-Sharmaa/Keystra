/**
 * webhooks.router.ts — QStash "God Handler" endpoint.
 *
 * ═══════════════════════════════════════════════════════════════
 *  MIGRATION STATUS: PHASE 3 — Webhook receiver created.
 *
 *  Mounted at: POST /api/webhooks/process-session
 *
 *  Security:
 *    QStash signs every delivery with an HMAC-SHA256 signature over
 *    the raw request body. The Receiver verifies this before any
 *    business logic runs. In local dev (signing keys absent) the
 *    check is skipped with a loud warning — never disable in prod.
 *
 *  Fan-out strategy:
 *    The three pure worker functions run concurrently via Promise.all.
 *    Any individual failure throws, causing a 500 response that
 *    signals QStash to retry the entire payload (idempotent by design).
 *
 *  Retry contract:
 *    QStash retries on any non-2xx. Workers are idempotent so retries
 *    are safe. Malformed payloads (Zod failure) return 400 — QStash
 *    does NOT retry 4xx, preventing infinite loops on bad data.
 * ═══════════════════════════════════════════════════════════════
 */

import { Router, Request, Response } from 'express';
import { Receiver }                  from '@upstash/qstash';
import { z }                         from 'zod';
import { env }                       from '../../config/env';
import { logger }                    from '../../utils/logger';
import { processAnalytics }          from '../../workers/analyticsWorker';
import { processAchievements }       from '../../workers/achievementWorker';
import { processStreak }             from '../../workers/streakWorker';
import { processArchival }           from '../../workers/archivalWorker';

const router = Router();

// Initialised on first call so the server still boots in local dev without
// signing keys. getReceiver() returns null → verification is skipped with a
// warning. NEVER skip in production — PUBLIC_API_URL + signing keys must be set.
let _receiver: Receiver | null | undefined; // undefined = not yet attempted

function getReceiver(): Receiver | null {
  if (_receiver !== undefined) return _receiver;

  if (!env.QSTASH_CURRENT_SIGNING_KEY || !env.QSTASH_NEXT_SIGNING_KEY) {
    logger.warn(
      '[Webhook] QSTASH_CURRENT_SIGNING_KEY / QSTASH_NEXT_SIGNING_KEY not set. ' +
      'Signature verification is DISABLED — local dev mode only.',
    );
    _receiver = null;
    return null;
  }

  _receiver = new Receiver({
    currentSigningKey: env.QSTASH_CURRENT_SIGNING_KEY,
    nextSigningKey:    env.QSTASH_NEXT_SIGNING_KEY,
  });
  return _receiver;
}

const SessionWebhookSchema = z.object({
  sessionId: z.string().uuid(),
  userId:    z.string().uuid(),
  wpm:       z.number().min(0).max(400),
  accuracy:  z.number().min(0).max(100),
  timezone:  z.string().max(64).optional(),
});

router.post('/process-session', async (req: Request, res: Response): Promise<void> => {
  try {
    const receiver = getReceiver();

    // Fail closed in production if QStash signing keys are not configured
    if (!receiver && env.NODE_ENV === 'production') {
      logger.error('[Webhook] QStash signing keys missing in production — refusing unauthenticated webhook');
      res.status(500).json({ success: false, error: 'Webhook signature verification misconfigured' });
      return;
    }

    if (receiver) {
      const signature = req.headers['upstash-signature'];
      const rawBody   = req.rawBody;

      if (!signature || typeof signature !== 'string') {
        logger.warn('[Webhook] Request missing upstash-signature header — rejected');
        res.status(401).json({ success: false, error: 'Missing signature' });
        return;
      }

      if (!rawBody) {
        logger.error('[Webhook] rawBody is undefined — verify callback not wired in express.json()');
        res.status(500).json({ success: false, error: 'Raw body unavailable' });
        return;
      }

      if (!env.PUBLIC_API_URL) {
        logger.error('[Webhook] PUBLIC_API_URL not set — cannot construct canonical URL for signature check');
        res.status(500).json({ success: false, error: 'Server misconfiguration' });
        return;
      }

      const baseUrl = env.PUBLIC_API_URL.replace(/\/+$/, '');
      try {
        const isValid = await receiver.verify({
          body: rawBody.toString(),
          signature,
          url: `${baseUrl}/api/webhooks/process-session`,
        });

        if (!isValid) {
          logger.warn('[Webhook] Invalid QStash signature — rejected');
          res.status(401).json({ success: false, error: 'Invalid signature' });
          return;
        }
      } catch (err) {
        logger.warn({ err }, '[Webhook] Signature verification threw — rejected');
        res.status(401).json({ success: false, error: 'Signature verification error' });
        return;
      }

      logger.info('[Webhook] Signature verified ✓');
    }

    const parsed = SessionWebhookSchema.safeParse(req.body);

    if (!parsed.success) {
      logger.warn({ issues: parsed.error.issues }, '[Webhook] Invalid payload schema — not retrying');
      res.status(400).json({
        success: false,
        error:   'Invalid payload',
        details: parsed.error.issues.map((i) => i.message),
      });
      return;
    }

    const { sessionId, userId, timezone } = parsed.data;
    const wpm      = Math.round(parsed.data.wpm);
    const accuracy = Math.round(parsed.data.accuracy * 100) / 100;

    logger.info({ sessionId, userId, wpm, accuracy }, '[Webhook] Processing session event');

    // Run analytics and streak FIRST so processAchievements reads up-to-date totals & streak_days
    await Promise.all([
      processAnalytics(sessionId, userId),
      processStreak(userId, timezone),
    ]);
    await processAchievements(userId, wpm, accuracy);

    logger.info({ sessionId, userId }, '[Webhook] All workers completed ✓');
    res.status(200).json({ success: true });
  } catch (err) {
    logger.error({ err }, '[Webhook] Worker execution failed — QStash will retry');
    if (!res.headersSent) {
      res.status(500).json({ success: false, error: 'Processing failed — will retry' });
    }
  }
});

/**
 * QStash Scheduled Cron Webhook (e.g. `0 2 * * *`) — archives raw keystroke_payload
 * older than `olderThanDays` (default 30) so typing_sessions stays compact.
 */
router.post('/archive-sessions', async (req: Request, res: Response): Promise<void> => {
  try {
    const receiver = getReceiver();
    if (!receiver && env.NODE_ENV === 'production') {
      res.status(500).json({ success: false, error: 'Webhook signature verification misconfigured' });
      return;
    }

    if (receiver) {
      const signature = req.headers['upstash-signature'];
      const hasBody   = Number(req.headers['content-length'] ?? 0) > 0;
      const bodyStr   = req.rawBody ? req.rawBody.toString('utf8') : (hasBody ? null : '');
      if (!signature || typeof signature !== 'string' || bodyStr === null || !env.PUBLIC_API_URL) {
        res.status(401).json({ success: false, error: 'Missing or invalid signature' });
        return;
      }
      const baseUrl = env.PUBLIC_API_URL.replace(/\/+$/, '');
      const isValid = await receiver.verify({
        body: bodyStr,
        signature,
        url: `${baseUrl}/api/webhooks/archive-sessions`,
      }).catch(() => false);
      if (!isValid) {
        res.status(401).json({ success: false, error: 'Invalid signature' });
        return;
      }
    }

    const rawDays = Number(req.body?.olderThanDays ?? 30);
    const olderThanDays = Number.isFinite(rawDays) && rawDays >= 1 ? Math.floor(rawDays) : 30;
    await processArchival(olderThanDays);
    res.status(200).json({ success: true, olderThanDays });
  } catch (err) {
    logger.error({ err }, '[Webhook] Archival execution failed');
    if (!res.headersSent) {
      res.status(500).json({ success: false, error: 'Archival failed' });
    }
  }
});

export default router;
