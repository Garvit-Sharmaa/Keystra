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
const FRONTEND_URL       = (env.FRONTEND_URL ?? 'http://localhost:3000').replace(/\/+$/, '');
const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;
const OAUTH_STATE_COOKIE = 'keystra_oauth_state';

// Domain-separated HMAC key derived from JWT_SECRET (never reuses JWT signing key directly)
function getOAuthStateKey(): Buffer {
  return crypto.createHash('sha256').update(`keystra:oauth-state:${env.JWT_SECRET}`).digest();
}

function parseCookieHeader(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) {
      try {
        out[k] = decodeURIComponent(v);
      } catch {
        out[k] = v;
      }
    }
  }
  return out;
}

function setOAuthStateCookie(res: Response, state: string): void {
  const parts = [
    `${OAUTH_STATE_COOKIE}=${encodeURIComponent(state)}`,
    'Path=/api/auth',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${Math.floor(OAUTH_STATE_TTL_MS / 1000)}`,
  ];
  if (env.NODE_ENV === 'production') parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearOAuthStateCookie(res: Response): void {
  const parts = [
    `${OAUTH_STATE_COOKIE}=`,
    'Path=/api/auth',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0',
  ];
  if (env.NODE_ENV === 'production') parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

function createSignedOAuthState(provider: string): string {
  const payload = `${provider}.${Date.now()}.${crypto.randomBytes(16).toString('hex')}`;
  const sig = crypto
    .createHmac('sha256', getOAuthStateKey())
    .update(payload)
    .digest('hex');
  return `${payload}.${sig}`;
}

function verifySignedOAuthState(provider: string, rawState: unknown, cookieState: string | undefined): boolean {
  if (typeof rawState !== 'string' || !cookieState) return false;
  if (rawState.length !== cookieState.length) return false;
  if (!crypto.timingSafeEqual(Buffer.from(rawState), Buffer.from(cookieState))) return false;

  const parts = rawState.split('.');
  if (parts.length !== 4) return false;
  const [stateProvider, tsStr, nonce, sig] = parts;
  if (stateProvider !== provider || !nonce) return false;
  const ts = Number(tsStr);
  if (!Number.isFinite(ts) || Date.now() - ts > OAUTH_STATE_TTL_MS || Date.now() + 60_000 < ts) {
    return false;
  }
  const payload  = `${stateProvider}.${tsStr}.${nonce}`;
  const expected = crypto.createHmac('sha256', getOAuthStateKey()).update(payload).digest('hex');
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
    const cookies     = parseCookieHeader(req.headers.cookie);
    const cookieState = cookies[OAUTH_STATE_COOKIE];
    clearOAuthStateCookie(res);
    if (!verifySignedOAuthState(provider, req.query.state, cookieState)) {
      res.redirect(`${FRONTEND_URL}/login?error=InvalidOAuthState`);
      return;
    }
    next();
  };
}

function authenticateOAuthCallback(provider: 'google' | 'github') {
  return (req: Request, res: Response, next: NextFunction) => {
    passport.authenticate(provider, { session: false }, (err: any, user: any) => {
      if (err || !user) {
        const errCode = typeof err?.code === 'string' ? err.code : 'OAuthFailed';
        res.redirect(`${FRONTEND_URL}/login?error=${encodeURIComponent(errCode)}`);
        return;
      }
      req.user = user;
      next();
    })(req, res, next);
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
    setOAuthStateCookie(res, state);
    passport.authenticate('google', { scope: ['profile', 'email'], session: false, state })(req, res, next);
  },
);
router.get(
  '/google/callback',
  authRateLimiter,
  ensureConfigured(isGoogleOAuthConfigured, 'Google'),
  validateOAuthState('google'),
  authenticateOAuthCallback('google'),
  handleOAuthCallback,
);

router.get(
  '/github',
  authRateLimiter,
  ensureConfigured(isGitHubOAuthConfigured, 'GitHub'),
  (req, res, next) => {
    const state = createSignedOAuthState('github');
    setOAuthStateCookie(res, state);
    passport.authenticate('github', { scope: ['user:email'], session: false, state })(req, res, next);
  },
);
router.get(
  '/github/callback',
  authRateLimiter,
  ensureConfigured(isGitHubOAuthConfigured, 'GitHub'),
  validateOAuthState('github'),
  authenticateOAuthCallback('github'),
  handleOAuthCallback,
);

export default router;
