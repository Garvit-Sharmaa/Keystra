import express, { Application, Request } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import compression from 'compression';
import { apiRateLimiter } from './middleware/rateLimiter';
import { requestLogger } from './middleware/requestLogger';
import { errorHandler } from './middleware/errorHandler';
import authRouter     from './modules/auth/auth.router';
import sessionsRouter from './modules/sessions/sessions.router';
import analyticsRouter from './modules/analytics/analytics.router';
import lessonsRouter  from './modules/lessons/lessons.router';
import webhooksRouter from './modules/webhooks/webhooks.router';
import raceRouter     from './modules/race/race.router';
import arcadeRouter   from './modules/arcade/arcade.router';
import passport from './modules/auth/passport';
import { env } from './config/env';

// The QStash signature verifier needs the raw request buffer (before JSON
// parsing). We capture it in the express.json() verify callback below and
// stash it here so the webhook handler can read it without a second parse.
declare global {
  namespace Express {
    interface Request {
      rawBody?: Buffer;
    }
  }
}

export function createApp(): Application {
  const app = express();

  app.set('trust proxy', 1);

  app.use(helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  }));

  const frontendOrigin = (env.FRONTEND_URL ?? 'http://localhost:3000').replace(/\/+$/, '');
  const allowedOrigins = env.NODE_ENV === 'production'
    ? [frontendOrigin]
    : Array.from(new Set(['http://localhost:3000', frontendOrigin]));

  app.use(cors({
    origin: (origin, callback) => {
      // Allow server-to-server / curl / Electron non-origin requests
      if (!origin) return callback(null, true);
      if (allowedOrigins.includes(origin)) return callback(null, true);
      // Allow local loopback origin used by the Keystra Windows Desktop (.exe) shell
      if (/^http:\/\/127\.0\.0\.1:\d+$/.test(origin)) return callback(null, true);
      return callback(null, false);
    },
    credentials: true,
    allowedHeaders: ['Content-Type', 'Authorization'],
    exposedHeaders: ['RateLimit-Remaining', 'X-RateLimit-Remaining'],
  }));

  // IMPORTANT — verify callback fires BEFORE body parsing and gives us the
  // raw Buffer. The QStash webhook handler reads req.rawBody to verify the
  // HMAC signature. Do NOT use JSON.stringify(req.body) for this — whitespace
  // / key-order differences will break the signature check every time.
  app.use(express.json({
    limit:  '2mb', // keystroke payloads can be large
    verify: (req: Request, _res, buf) => { req.rawBody = buf; },
  }));
  app.use(express.urlencoded({ extended: true }));
  app.use(compression());

  app.use(requestLogger);

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString(), env: env.NODE_ENV });
  });

  // Webhooks MUST be mounted BEFORE the rate limiter — QStash is a trusted
  // server-to-server caller; rate-limiting its retries causes cascading
  // failures. Signature verification (inside the router) is the security gate.
  app.use('/api/webhooks', webhooksRouter);

  app.use('/api', apiRateLimiter);

  app.use(passport.initialize());

  app.use('/api/auth',      authRouter);
  app.use('/api/sessions',  sessionsRouter);
  app.use('/api/analytics', analyticsRouter);
  app.use('/api/lessons',   lessonsRouter);
  app.use('/api/race',      raceRouter);
  app.use('/api/arcade',    arcadeRouter);

  app.use((_req, res) => {
    res.status(404).json({ success: false, error: { message: 'Route not found', code: 'NOT_FOUND' } });
  });

  app.use(errorHandler);

  return app;
}
