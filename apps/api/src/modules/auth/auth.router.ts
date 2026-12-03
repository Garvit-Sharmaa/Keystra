import crypto from 'crypto';
import { Router, Request, Response, NextFunction } from 'express';
import { authRateLimiter } from '../../middleware/rateLimiter';
import { requireAuth }     from '../../middleware/authMiddleware';
import {
  handleRegister,
  handleLogin,
  handleRefresh,
  handleLogout,
  handleOAuthExchange,
  handleMe,
} from './auth.controller';
import passport, { isGoogleOAuthConfigured, isGitHubOAuthConfigured } from './passport';
import { handleOAuthCallback } from './oauth.controller';
import { env } from '../../config/env';

const router = Router();
const FRONTEND_URL = (process.env.FRONTEND_URL ?? 'http://localhost:3000').replace(/\/+$/, '');
const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;

function createSignedOAuthState(provider: string): string {
  const payload = `${provider}.${Date.now()}.${crypto.randomBytes(12).toString('hex')}`;
  const sig = crypto
    .createHmac('sha256', env.JWT_SECRET)
    .update(payload)
    .digest('hex');
  return `${payload}.${sig}`;
}

function verifySignedOAuthState(provider: string, rawState: unknown): boolean {
  if (typeof rawState !== 'string') return false;
  const parts = rawState.split('.');
  if (parts.length !== 4) return false;
  const [stateProvider, tsStr, nonce, sig] = parts;
  if (stateProvider !== provider || !nonce) return false;
  const ts = Number(tsStr);
  if (!Number.isFinite(ts) || Date.now() - ts > OAUTH_STATE_TTL_MS || Date.now() + 60_000 < ts) {
    return false;
  }
  const payload  = `${stateProvider}.${tsStr}.${nonce}`;
  const expected = crypto.createHmac('sha256', env.JWT_SECRET).update(payload).digest('hex');
  if (sig.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
}

function ensureConfigured(configured: boolean, provider: string) {
  return (_req: Request, res: Response, next: NextFunction) => {
    if (!configured) {
      res.status(503).json({
        success: false,
        error: { message: `${provider} OAuth is not configured on this server`, code: 'OAUTH_NOT_CONFIGURED' },
      });
      return;
    }
    next();
  };
}

function validateOAuthState(provider: string) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!verifySignedOAuthState(provider, req.query.state)) {
      res.redirect(`${FRONTEND_URL}/login?error=InvalidOAuthState`);
      return;
    }
    next();
  };
}

router.post('/register',       authRateLimiter, handleRegister);
router.post('/login',          authRateLimiter, handleLogin);
router.post('/refresh',        authRateLimiter, handleRefresh);
router.post('/logout',         authRateLimiter, handleLogout);
router.post('/oauth/exchange', authRateLimiter, handleOAuthExchange);
router.get ('/me',             requireAuth,     handleMe);

router.get(
  '/google',
  authRateLimiter,
  ensureConfigured(isGoogleOAuthConfigured, 'Google'),
  (req, res, next) => {
    const state = createSignedOAuthState('google');
    passport.authenticate('google', { scope: ['profile', 'email'], session: false, state })(req, res, next);
  },
);
router.get(
  '/google/callback',
  authRateLimiter,
  ensureConfigured(isGoogleOAuthConfigured, 'Google'),
  validateOAuthState('google'),
  passport.authenticate('google', { session: false, failureRedirect: `${FRONTEND_URL}/login?error=OAuthFailed` }),
  handleOAuthCallback,
);

router.get(
  '/github',
  authRateLimiter,
  ensureConfigured(isGitHubOAuthConfigured, 'GitHub'),
  (req, res, next) => {
    const state = createSignedOAuthState('github');
    passport.authenticate('github', { scope: ['user:email'], session: false, state })(req, res, next);
  },
);
router.get(
  '/github/callback',
  authRateLimiter,
  ensureConfigured(isGitHubOAuthConfigured, 'GitHub'),
  validateOAuthState('github'),
  passport.authenticate('github', { session: false, failureRedirect: `${FRONTEND_URL}/login?error=OAuthFailed` }),
  handleOAuthCallback,
);

export default router;
