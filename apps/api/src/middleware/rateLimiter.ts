import type { Request, Response, NextFunction, RequestHandler } from 'express';
import rateLimit from 'express-rate-limit';
import { Ratelimit } from '@upstash/ratelimit';
import { Redis }     from '@upstash/redis';
import { env }       from '../config/env';

const upstashRedis =
  env.UPSTASH_REDIS_REST_URL && env.UPSTASH_REDIS_REST_TOKEN
    ? new Redis({
        url:   env.UPSTASH_REDIS_REST_URL,
        token: env.UPSTASH_REDIS_REST_TOKEN,
      })
    : null;

function createHybridLimiter(opts: {
  prefix:    string;
  max:       number;
  windowSec: number;
  message:   string;
  code:      string;
  keyFn?:    (req: Request) => string;
}): RequestHandler {
  const localLimiter = rateLimit({
    windowMs:        opts.windowSec * 1000,
    max:             opts.max,
    standardHeaders: true,
    legacyHeaders:   false,
    keyGenerator:    (req) => opts.keyFn?.(req) ?? req.ip ?? 'unknown',
    handler: (_req, res) => {
      res.status(429).json({
        success: false,
        error: { message: opts.message, code: opts.code },
      });
    },
  });

  if (!upstashRedis) return localLimiter;

  const distributed = new Ratelimit({
    redis:   upstashRedis,
    limiter: Ratelimit.slidingWindow(opts.max, `${opts.windowSec} s`),
    prefix:  `keystra:rl:${opts.prefix}`,
  });

  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const key = opts.keyFn?.(req) ?? req.ip ?? 'unknown';
      const { success, remaining, limit } = await distributed.limit(key);
      res.setHeader('RateLimit-Limit', String(limit));
      res.setHeader('RateLimit-Remaining', String(remaining));
      res.setHeader('X-RateLimit-Remaining', String(remaining));
      if (!success) {
        res.status(429).json({
          success: false,
          error: { message: opts.message, code: opts.code },
        });
        return;
      }
      next();
    } catch {
      // Fall back gracefully to in-memory limiter if Upstash is temporarily unreachable
      localLimiter(req, res, next);
    }
  };
}

export const apiRateLimiter = createHybridLimiter({
  prefix:    'api',
  windowSec: 15 * 60,
  max:       200,
  message:   'Too many requests. Slow down.',
  code:      'RATE_LIMIT_EXCEEDED',
});

export const authRateLimiter = createHybridLimiter({
  prefix:    'auth',
  windowSec: 15 * 60,
  max:       20,
  message:   'Too many auth attempts. Try again later.',
  code:      'AUTH_RATE_LIMIT',
});

// Keyed by authenticated userId so shared NAT/school Wi-Fi users don't throttle each other
export const sessionSubmitLimiter = createHybridLimiter({
  prefix:    'session-submit',
  windowSec: 10,
  max:       3,
  message:   'Session submitted too quickly.',
  code:      'SESSION_RATE_LIMIT',
  keyFn:     (req) => req.user?.sub ?? req.ip ?? 'unknown',
});

export const arcadeSubmitLimiter = createHybridLimiter({
  prefix:    'arcade-submit',
  windowSec: 5 * 60,
  max:       15,
  message:   'Too many arcade submissions. Please wait a moment.',
  code:      'ARCADE_RATE_LIMIT',
  keyFn:     (req) => req.user?.sub ?? req.ip ?? 'unknown',
});

export const raceCreateLimiter = createHybridLimiter({
  prefix:    'race-create',
  windowSec: 5 * 60,
  max:       15,
  message:   'Too many race rooms created. Slow down.',
  code:      'RACE_RATE_LIMIT',
  keyFn:     (req) => req.user?.sub ?? req.ip ?? 'unknown',
});

