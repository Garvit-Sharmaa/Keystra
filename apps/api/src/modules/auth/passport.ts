import passport from 'passport';
import { Strategy as GoogleStrategy } from 'passport-google-oauth20';
import { Strategy as GitHubStrategy } from 'passport-github2';
import { env } from '../../config/env';
import { findOrCreateOAuthUser } from './oauth.service';

export const isGoogleOAuthConfigured = Boolean(
  env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && env.GOOGLE_CALLBACK_URL,
);

export const isGitHubOAuthConfigured = Boolean(
  env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET && env.GITHUB_CALLBACK_URL,
);

if (isGoogleOAuthConfigured) {
  passport.use(
    new GoogleStrategy(
      {
        clientID: env.GOOGLE_CLIENT_ID!,
        clientSecret: env.GOOGLE_CLIENT_SECRET!,
        callbackURL: env.GOOGLE_CALLBACK_URL!,
      },
      async (_accessToken: string, _refreshToken: string, profile: any, done: any) => {
        try {
          const primaryEmail = profile.emails?.[0];
          const email = primaryEmail?.value ?? '';
          const emailVerified = primaryEmail?.verified === true || profile._json?.email_verified === true;
          const userTokens = await findOrCreateOAuthUser({
            provider: 'google',
            oauthId: profile.id,
            email,
            emailVerified,
            username: profile.displayName || profile.username || 'GoogleUser',
            avatarUrl: profile.photos?.[0]?.value,
          });
          done(null, userTokens);
        } catch (error) {
          done(error);
        }
      },
    ),
  );
}

if (isGitHubOAuthConfigured) {
  passport.use(
    new GitHubStrategy(
      {
        clientID:     env.GITHUB_CLIENT_ID!,
        clientSecret: env.GITHUB_CLIENT_SECRET!,
        callbackURL:  env.GITHUB_CALLBACK_URL!,
        scope:        ['user:email'],
        allRawEmails: true,
      } as any,
      async (_accessToken: string, _refreshToken: string, profile: any, done: any) => {
        try {
          const verifiedPrimary = profile.emails?.find((e: any) => e.primary && e.verified);
          const anyVerified     = profile.emails?.find((e: any) => e.verified);
          const fallbackEmail   = profile.emails?.find((e: any) => e.primary) ?? profile.emails?.[0];
          const chosen          = verifiedPrimary ?? anyVerified ?? fallbackEmail;
          const email           = chosen?.value ?? '';
          const emailVerified   = Boolean(chosen?.verified);
          const userTokens = await findOrCreateOAuthUser({
            provider: 'github',
            oauthId: profile.id,
            email,
            emailVerified,
            username: profile.username || profile.displayName || 'GitHubUser',
            avatarUrl: profile.photos?.[0]?.value,
          });
          done(null, userTokens);
        } catch (error) {
          done(error);
        }
      },
    ),
  );
}

export default passport;
