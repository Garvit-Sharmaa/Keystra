import { pool, withTransaction } from '../../config/database';
import { issueTokenPair }        from '../../utils/jwt';
import { createError }           from '../../middleware/errorHandler';
import { persistRefreshToken }   from './auth.service';
import { getRankForXp }          from '@keystra/shared';
import type { AuthTokens }       from '@keystra/shared';

interface OAuthProfile {
  provider:      'google' | 'github';
  oauthId:       string;
  email:         string;
  emailVerified: boolean;
  username:      string;
  avatarUrl?:    string;
}

export async function findOrCreateOAuthUser(
  profile: OAuthProfile,
): Promise<AuthTokens & { userId: string }> {
  const { provider, oauthId, email, emailVerified, username, avatarUrl } = profile;
  const emailLower = email.trim().toLowerCase();

  // 1. Look up by (oauth_provider, oauth_id) — must be active!
  const byOAuth = await pool.query<{
    id: string; email: string; username: string; xp: number;
  }>(
    `SELECT u.id, u.email, u.username, COALESCE(u.xp, 0) AS xp
     FROM users u
     WHERE u.oauth_provider = $1 AND u.oauth_id = $2 AND u.is_active = true
     LIMIT 1`,
    [provider, oauthId],
  );

  if (byOAuth.rows.length) {
    const user = byOAuth.rows[0];
    const issued = issueTokenPair({
      id: user.id,
      email: user.email,
      username: user.username,
      rank: getRankForXp(user.xp),
    });
    await persistRefreshToken(user.id, issued.refreshJti, issued.refreshToken, issued.refreshExpiresAt);
    return { accessToken: issued.accessToken, refreshToken: issued.refreshToken, expiresIn: issued.expiresIn, userId: user.id };
  }

  // Reject missing/empty emails so two private-email accounts can never collide on ''
  if (!emailLower) {
    throw createError(
      'OAuth provider did not return an email address. Please make your email visible or use email/password login.',
      400,
      'OAUTH_EMAIL_REQUIRED',
    );
  }

  // 2. Email already registered → only auto-link when provider verified the email
  const byEmail = await pool.query<{
    id: string; username: string; xp: number; oauth_provider: string | null; is_active: boolean;
  }>(
    `SELECT u.id, u.username, COALESCE(u.xp, 0) AS xp, u.oauth_provider, u.is_active
     FROM users u
     WHERE u.email = $1
     LIMIT 1`,
    [emailLower],
  );

  if (byEmail.rows.length) {
    const user = byEmail.rows[0];
    if (!user.is_active) {
      throw createError('Account is deactivated', 403, 'ACCOUNT_DEACTIVATED');
    }
    if (!emailVerified) {
      throw createError(
        'Cannot link unverified OAuth email to an existing account.',
        403,
        'OAUTH_EMAIL_UNVERIFIED',
      );
    }
    if (user.oauth_provider && user.oauth_provider !== 'local' && user.oauth_provider !== provider) {
      throw createError(
        `This email is already linked with ${user.oauth_provider}. Please sign in with ${user.oauth_provider}.`,
        409,
        'OAUTH_PROVIDER_CONFLICT',
      );
    }

    await pool.query(
      `UPDATE users
       SET oauth_provider = $1, oauth_id = $2, avatar_url = COALESCE(avatar_url, $3), updated_at = NOW()
       WHERE id = $4`,
      [provider, oauthId, avatarUrl ?? null, user.id],
    );
    const issued = issueTokenPair({
      id: user.id,
      email: emailLower,
      username: user.username,
      rank: getRankForXp(user.xp),
    });
    await persistRefreshToken(user.id, issued.refreshJti, issued.refreshToken, issued.refreshExpiresAt);
    return { accessToken: issued.accessToken, refreshToken: issued.refreshToken, expiresIn: issued.expiresIn, userId: user.id };
  }

  // 3. Brand-new user — atomic creation with username collision retries
  const baseName = username.replace(/[^a-zA-Z0-9_]/g, '').slice(0, 24) || 'user';

  const newUser = await withTransaction(async (client) => {
    let finalUsername = baseName;
    for (let attempt = 0; attempt < 6; attempt++) {
      const candidate = attempt === 0
        ? baseName
        : `${baseName}_${Math.floor(1000 + Math.random() * 9000)}`;
      const taken = await client.query('SELECT 1 FROM users WHERE username = $1', [candidate]);
      if (!taken.rows.length) {
        finalUsername = candidate;
        break;
      }
      if (attempt === 5) {
        finalUsername = `${baseName.slice(0, 16)}_${Date.now().toString(36)}`;
      }
    }

    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO users (email, username, oauth_provider, oauth_id, avatar_url)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [emailLower, finalUsername, provider, oauthId, avatarUrl ?? null],
    );
    const created = rows[0];

    await client.query(
      'INSERT INTO user_statistics (user_id) VALUES ($1) ON CONFLICT DO NOTHING',
      [created.id],
    );
    await client.query(
      'INSERT INTO user_streaks (user_id) VALUES ($1) ON CONFLICT DO NOTHING',
      [created.id],
    );

    return { id: created.id, username: finalUsername };
  });

  const issued = issueTokenPair({
    id: newUser.id,
    email: emailLower,
    username: newUser.username,
    rank: 'bronze',
  });
  await persistRefreshToken(newUser.id, issued.refreshJti, issued.refreshToken, issued.refreshExpiresAt);
  return { accessToken: issued.accessToken, refreshToken: issued.refreshToken, expiresIn: issued.expiresIn, userId: newUser.id };
}
