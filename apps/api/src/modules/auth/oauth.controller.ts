import { Request, Response } from 'express';
import type { AuthTokens } from '@keystra/shared';
import { createOAuthExchangeCode } from './oauthCodeStore';
import { env } from '../../config/env';

const FRONTEND_URL = (env.FRONTEND_URL ?? 'http://localhost:3000').replace(/\/+$/, '');

export function handleOAuthCallback(req: Request, res: Response) {
  const userTokens = req.user as (AuthTokens & { userId: string }) | undefined;

  if (!userTokens) {
    return res.redirect(`${FRONTEND_URL}/login?error=OAuthFailed`);
  }

  // Issue a short-lived (60s), single-use exchange code instead of putting tokens in the URL
  const code = createOAuthExchangeCode(userTokens);
  res.redirect(`${FRONTEND_URL}/oauth/callback?code=${encodeURIComponent(code)}`);
}
