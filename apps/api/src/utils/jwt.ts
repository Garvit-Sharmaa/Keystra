import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import type { JwtPayload, UserRank } from '@keystra/shared';

function parseDurationSeconds(expr: string, fallbackSec: number): number {
  const match = expr.trim().match(/^(\d+)([smhd]?)$/i);
  if (!match) return fallbackSec;
  const val  = parseInt(match[1], 10);
  const unit = (match[2] || 's').toLowerCase();
  if (unit === 'm') return val * 60;
  if (unit === 'h') return val * 3600;
  if (unit === 'd') return val * 86_400;
  return val;
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function signAccessToken(payload: Omit<JwtPayload, 'iat' | 'exp'>): string {
  return jwt.sign(payload, env.JWT_SECRET, {
    expiresIn: env.JWT_EXPIRES_IN as jwt.SignOptions['expiresIn'],
    algorithm: 'HS256',
  });
}

export function signRefreshToken(userId: string, jti = crypto.randomUUID()): {
  token: string;
  jti: string;
  expiresAt: Date;
} {
  const ttlSec = parseDurationSeconds(env.JWT_REFRESH_EXPIRES_IN, 7 * 86_400);
  const token  = jwt.sign({ sub: userId, jti }, env.JWT_REFRESH_SECRET, {
    expiresIn: env.JWT_REFRESH_EXPIRES_IN as jwt.SignOptions['expiresIn'],
    algorithm: 'HS256',
  });
  return { token, jti, expiresAt: new Date(Date.now() + ttlSec * 1000) };
}

export function verifyAccessToken(token: string): JwtPayload {
  return jwt.verify(token, env.JWT_SECRET, { algorithms: ['HS256'] }) as JwtPayload;
}

export function verifyRefreshToken(token: string): { sub: string; jti?: string } {
  return jwt.verify(token, env.JWT_REFRESH_SECRET, { algorithms: ['HS256'] }) as {
    sub: string;
    jti?: string;
  };
}

export function issueTokenPair(user: {
  id: string;
  email: string;
  username: string;
  rank: UserRank;
}) {
  const accessToken = signAccessToken({
    sub:      user.id,
    email:    user.email,
    username: user.username,
    rank:     user.rank,
  });
  const refresh   = signRefreshToken(user.id);
  const expiresIn = parseDurationSeconds(env.JWT_EXPIRES_IN, 900);
  return {
    accessToken,
    refreshToken: refresh.token,
    refreshJti:   refresh.jti,
    refreshExpiresAt: refresh.expiresAt,
    expiresIn,
  };
}
