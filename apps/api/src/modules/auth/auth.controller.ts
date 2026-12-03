import { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { registerUser, loginUser, refreshTokens, revokeRefreshToken } from './auth.service';
import { consumeOAuthExchangeCode } from './oauthCodeStore';
import { verifyRefreshToken } from '../../utils/jwt';
import { createError }        from '../../middleware/errorHandler';

const RegisterSchema = z.object({
  email:    z.string().email(),
  username: z.string().min(3).max(30).regex(/^[a-zA-Z0-9_-]+$/),
  password: z.string().min(8).max(72),
});

const LoginSchema = z.object({
  email:    z.string().email(),
  password: z.string().min(1),
});

export async function handleRegister(
  req: Request, res: Response, next: NextFunction,
): Promise<void> {
  try {
    const parsed = RegisterSchema.safeParse(req.body);
    if (!parsed.success) {
      return next(createError(
        parsed.error.issues.map((i) => i.message).join('; '),
        400, 'VALIDATION_ERROR',
      ));
    }
    const result = await registerUser(parsed.data);
    res.status(201).json({ success: true, data: result });
  } catch (err) { next(err); }
}

export async function handleLogin(
  req: Request, res: Response, next: NextFunction,
): Promise<void> {
  try {
    const parsed = LoginSchema.safeParse(req.body);
    if (!parsed.success) {
      return next(createError('Invalid email or password', 400, 'VALIDATION_ERROR'));
    }
    const result = await loginUser(parsed.data);
    res.json({ success: true, data: result });
  } catch (err) { next(err); }
}

export async function handleRefresh(
  req: Request, res: Response, next: NextFunction,
): Promise<void> {
  try {
    const { refreshToken } = req.body;
    if (!refreshToken) return next(createError('Refresh token required', 400, 'MISSING_TOKEN'));

    const payload = verifyRefreshToken(refreshToken);
    const tokens  = await refreshTokens(payload.sub, refreshToken, payload.jti);
    res.json({ success: true, data: tokens });
  } catch (err: any) {
    if (err.name === 'JsonWebTokenError' || err.name === 'TokenExpiredError') {
      return next(createError('Invalid or expired refresh token', 401, 'INVALID_REFRESH'));
    }
    next(err);
  }
}

export async function handleLogout(
  req: Request, res: Response, next: NextFunction,
): Promise<void> {
  try {
    const refreshToken = typeof req.body?.refreshToken === 'string' ? req.body.refreshToken : undefined;
    if (refreshToken) {
      try {
        const payload = verifyRefreshToken(refreshToken);
        await revokeRefreshToken(payload.jti, refreshToken);
      } catch {
        await revokeRefreshToken(undefined, refreshToken);
      }
    }
    res.json({ success: true, data: { loggedOut: true } });
  } catch (err) { next(err); }
}

export async function handleOAuthExchange(
  req: Request, res: Response, next: NextFunction,
): Promise<void> {
  try {
    const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
    if (!code) {
      return next(createError('OAuth exchange code is required', 400, 'MISSING_CODE'));
    }
    const tokens = consumeOAuthExchangeCode(code);
    if (!tokens) {
      return next(createError('Invalid or expired OAuth code', 401, 'INVALID_OAUTH_CODE'));
    }
    res.json({ success: true, data: tokens });
  } catch (err) { next(err); }
}

export async function handleMe(
  req: Request, res: Response,
): Promise<void> {
  res.json({ success: true, data: req.user });
}
