import { pool, withTransaction }      from '../../config/database';
import { hashPassword, verifyPassword } from '../../utils/crypto';
import { issueTokenPair }               from '../../utils/jwt';
import { createError }                  from '../../middleware/errorHandler';
import { getRankForXp }                 from '@keystra/shared';
import type { AuthTokens }              from '@keystra/shared';

interface RegisterInput { email: string; username: string; password: string; }
interface LoginInput    { email: string; password: string; }

// Valid 60-character bcrypt hash used for constant-time rejection when user doesn't exist
const DUMMY_BCRYPT_HASH = '$2b$12$C6UzMDM.H6dfI/f/IKxGhu6N.8B1Q9g2F6y8J5L2pK1N7r9S4t6u2';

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

    const tokens = issueTokenPair({
      id:       userId,
      email:    emailLower,
      username: input.username,
      rank:     'bronze',
    });

    return { ...tokens, userId };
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

  const tokens = issueTokenPair({
    id:       user.id,
    email:    emailLower,
    username: user.username,
    rank:     getRankForXp(user.xp),
  });

  return { ...tokens, userId: user.id };
}

export async function refreshTokens(userId: string): Promise<AuthTokens> {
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
  return issueTokenPair({
    id:       user.id,
    email:    user.email,
    username: user.username,
    rank:     getRankForXp(user.xp),
  });
}
