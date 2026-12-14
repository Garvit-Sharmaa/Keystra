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

// Only cache `true` (once table exists it won't disappear); never cache `false` on transient DB error
let refreshTokensTableConfirmed = false;

async function hasRefreshTokensTable(): Promise<boolean> {
  if (refreshTokensTableConfirmed) return true;
  try {
    const { rows } = await pool.query<{ exists: boolean }>(
      `SELECT EXISTS (
         SELECT 1 FROM information_schema.tables
          WHERE table_schema = 'public' AND table_name = 'refresh_tokens'
       ) AS exists`,
    );
    if (rows[0]?.exists) {
      refreshTokensTableConfirmed = true;
      return true;
    }
    return false;
  } catch {
    return false;
  }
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
  const stateful = await hasRefreshTokensTable();

  if (stateful) {
    if (!jti || !rawRefreshToken) {
      throw createError('Invalid refresh token', 401, 'INVALID_REFRESH');
    }

    const tokenDigest = hashToken(rawRefreshToken);

    // Atomic single-use revocation + user lookup inside a transaction to eliminate TOCTOU races
    return withTransaction(async (client) => {
      const revoked = await client.query<{ jti: string }>(
        `UPDATE refresh_tokens
            SET revoked_at = NOW()
          WHERE jti = $1
            AND user_id = $2
            AND token_hash = $3
            AND revoked_at IS NULL
            AND expires_at > NOW()
          RETURNING jti`,
        [jti, userId, tokenDigest],
      );

      if (revoked.rows.length === 0) {
        const { rows: tokRows } = await client.query<{
          user_id: string; token_hash: string; revoked_at: Date | null; expires_at: Date;
        }>(
          `SELECT user_id, token_hash, revoked_at, expires_at
             FROM refresh_tokens
            WHERE jti = $1
            LIMIT 1`,
          [jti],
        );

        const record = tokRows[0];
        if (!record || record.user_id !== userId || record.token_hash !== tokenDigest) {
          throw createError('Invalid refresh token', 401, 'INVALID_REFRESH');
        }

        if (record.revoked_at) {
          // Reuse of an already-rotated token → revoke all active tokens for this user
          await client.query(
            'UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL',
            [userId],
          );
          throw createError('Refresh token reuse detected — please sign in again', 401, 'TOKEN_REUSE_DETECTED');
        }

        throw createError('Refresh token expired', 401, 'INVALID_REFRESH');
      }

      const { rows } = await client.query<{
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

      await client.query(
        `INSERT INTO refresh_tokens (jti, user_id, token_hash, expires_at)
         VALUES ($1, $2, $3, $4)`,
        [issued.refreshJti, user.id, hashToken(issued.refreshToken), issued.refreshExpiresAt],
      );

      return {
        accessToken:  issued.accessToken,
        refreshToken: issued.refreshToken,
        expiresIn:    issued.expiresIn,
      };
    });
  }

  // Fallback before migration 012 is applied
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

  return {
    accessToken:  issued.accessToken,
    refreshToken: issued.refreshToken,
    expiresIn:    issued.expiresIn,
  };
}
