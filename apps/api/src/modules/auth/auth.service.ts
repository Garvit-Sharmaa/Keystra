import { pool, withTransaction }          from '../../config/database';
import { hashPassword, verifyPassword }     from '../../utils/crypto';
import { hashToken, issueTokenPair }        from '../../utils/jwt';
import { createError }                      from '../../middleware/errorHandler';
import { getRankForXp }                     from '@keystra/shared';
import type { AuthTokens }                  from '@keystra/shared';

interface RegisterInput { email: string; username: string; password: string; }
interface LoginInput    { email: string; password: string; }

// Valid 60-character bcrypt hash used for constant-time rejection when user doesn't exist
const DUMMY_BCRYPT_HASH = '$2b$12$C6UzMDM.H6dfI/f/IKxGhu6N.8B1Q9g2F6y8J5L2pK1N7r9S4t6u2';

let hasRefreshTokensTableCache: boolean | null = null;

async function hasRefreshTokensTable(): Promise<boolean> {
  if (hasRefreshTokensTableCache !== null) return hasRefreshTokensTableCache;
  try {
    const { rows } = await pool.query<{ exists: boolean }>(
      `SELECT EXISTS (
         SELECT 1 FROM information_schema.tables
          WHERE table_schema = 'public' AND table_name = 'refresh_tokens'
       ) AS exists`,
    );
    hasRefreshTokensTableCache = Boolean(rows[0]?.exists);
  } catch {
    hasRefreshTokensTableCache = false;
  }
  return hasRefreshTokensTableCache;
}

export async function persistRefreshToken(
  userId: string,
  jti: string,
  refreshToken: string,
  expiresAt: Date,
): Promise<void> {
  if (!(await hasRefreshTokensTable())) return;
  await pool.query(
    `INSERT INTO refresh_tokens (jti, user_id, token_hash, expires_at)
     VALUES ($1, $2, $3, $4)`,
    [jti, userId, hashToken(refreshToken), expiresAt],
  );
}

export async function revokeRefreshToken(jti?: string, rawToken?: string): Promise<void> {
  if (!(await hasRefreshTokensTable())) return;
  if (jti) {
    await pool.query(
      `UPDATE refresh_tokens SET revoked_at = NOW() WHERE jti = $1 AND revoked_at IS NULL`,
      [jti],
    );
  } else if (rawToken) {
    await pool.query(
      `UPDATE refresh_tokens SET revoked_at = NOW() WHERE token_hash = $1 AND revoked_at IS NULL`,
      [hashToken(rawToken)],
    );
  }
}

export async function registerUser(
  input: RegisterInput,
): Promise<AuthTokens & { userId: string }> {
  const emailLower   = input.email.toLowerCase();
  const passwordHash = await hashPassword(input.password);

  try {
    const userId = await withTransaction(async (client) => {
      const existing = await client.query(
        'SELECT id FROM users WHERE email = $1 OR username = $2 LIMIT 1',
        [emailLower, input.username],
      );
      if (existing.rows.length) {
        throw createError('Email or username already taken', 409, 'CONFLICT');
      }

      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO users (email, username, password_hash, oauth_provider)
         VALUES ($1, $2, $3, 'local') RETURNING id`,
        [emailLower, input.username, passwordHash],
      );
      const createdId = rows[0].id;

      await client.query(
        'INSERT INTO user_statistics (user_id) VALUES ($1) ON CONFLICT DO NOTHING',
        [createdId],
      );
      await client.query(
        'INSERT INTO user_streaks (user_id) VALUES ($1) ON CONFLICT DO NOTHING',
        [createdId],
      );

      return createdId;
    });

    const issued = issueTokenPair({
      id:       userId,
      email:    emailLower,
      username: input.username,
      rank:     'bronze',
    });
    await persistRefreshToken(userId, issued.refreshJti, issued.refreshToken, issued.refreshExpiresAt);

    return {
      accessToken:  issued.accessToken,
      refreshToken: issued.refreshToken,
      expiresIn:    issued.expiresIn,
      userId,
    };
  } catch (err: any) {
    if (err?.code === '23505') {
      throw createError('Email or username already taken', 409, 'CONFLICT');
    }
    throw err;
  }
}

export async function loginUser(input: LoginInput): Promise<AuthTokens & { userId: string }> {
  const emailLower = input.email.toLowerCase();
  const { rows } = await pool.query<{
    id: string; username: string; password_hash: string | null; xp: number;
  }>(
    `SELECT u.id, u.username, u.password_hash, COALESCE(u.xp, 0) AS xp
     FROM users u
     WHERE u.email = $1 AND u.is_active = true
     LIMIT 1`,
    [emailLower],
  );

  const user = rows[0];
  if (!user?.password_hash) {
    await verifyPassword(input.password, DUMMY_BCRYPT_HASH);
    throw createError('Invalid email or password', 401, 'INVALID_CREDENTIALS');
  }

  const valid = await verifyPassword(input.password, user.password_hash);
  if (!valid) {
    throw createError('Invalid email or password', 401, 'INVALID_CREDENTIALS');
  }

  const issued = issueTokenPair({
    id:       user.id,
    email:    emailLower,
    username: user.username,
    rank:     getRankForXp(user.xp),
  });
  await persistRefreshToken(user.id, issued.refreshJti, issued.refreshToken, issued.refreshExpiresAt);

  return {
    accessToken:  issued.accessToken,
    refreshToken: issued.refreshToken,
    expiresIn:    issued.expiresIn,
    userId:       user.id,
  };
}

export async function refreshTokens(
  userId: string,
  rawRefreshToken?: string,
  jti?: string,
): Promise<AuthTokens> {
  // Stateful token rotation & reuse detection when migration 012 is applied
  if (jti && rawRefreshToken && (await hasRefreshTokensTable())) {
    const { rows: tokRows } = await pool.query<{
      user_id: string; token_hash: string; revoked_at: Date | null; expires_at: Date;
    }>(
      `SELECT user_id, token_hash, revoked_at, expires_at
         FROM refresh_tokens
        WHERE jti = $1
        LIMIT 1`,
      [jti],
    );

    const record = tokRows[0];
    if (!record || record.user_id !== userId || record.token_hash !== hashToken(rawRefreshToken)) {
      throw createError('Invalid refresh token', 401, 'INVALID_REFRESH');
    }

    if (record.revoked_at) {
      // Reuse of an already-rotated token → revoke all active tokens for this user
      await pool.query(
        'UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL',
        [userId],
      );
      throw createError('Refresh token reuse detected — please sign in again', 401, 'TOKEN_REUSE_DETECTED');
    }

    if (record.expires_at.getTime() <= Date.now()) {
      throw createError('Refresh token expired', 401, 'INVALID_REFRESH');
    }

    await revokeRefreshToken(jti);
  }

  const { rows } = await pool.query<{
    id: string; email: string; username: string; xp: number;
  }>(
    `SELECT u.id, u.email, u.username, COALESCE(u.xp, 0) AS xp
     FROM users u
     WHERE u.id = $1 AND u.is_active = true`,
    [userId],
  );

  if (!rows.length) throw createError('User not found', 404, 'NOT_FOUND');

  const user = rows[0];
  const issued = issueTokenPair({
    id:       user.id,
    email:    user.email,
    username: user.username,
    rank:     getRankForXp(user.xp),
  });
  await persistRefreshToken(user.id, issued.refreshJti, issued.refreshToken, issued.refreshExpiresAt);

  return {
    accessToken:  issued.accessToken,
    refreshToken: issued.refreshToken,
    expiresIn:    issued.expiresIn,
  };
}
