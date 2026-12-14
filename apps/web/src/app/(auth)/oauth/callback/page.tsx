'use client';
import { useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { useUserStore } from '@/store/userStore';
import { authApi } from '@/lib/api';
import {
  setAccessTokenCookie,
  clearAccessTokenCookie,
  clearCachedUserData,
  scheduleGlobalRefresh,
} from '@/hooks/useAuth';

export default function OAuthCallbackPage() {
  const router     = useRouter();
  const isHydrated = useUserStore((s) => s.isHydrated);
  const setUser    = useUserStore((s) => s.setUser);

  const hasProcessed = useRef(false);

  useEffect(() => {
    if (!isHydrated || hasProcessed.current) return;

    const queryParams = new URLSearchParams(window.location.search);
    const code        = queryParams.get('code');
    const hash        = window.location.hash.substring(1);
    const hashParams  = new URLSearchParams(hash);

    // Strip code/tokens from browser URL/history immediately
    if (window.location.search || window.location.hash) {
      window.history.replaceState(null, '', window.location.pathname);
    }

    hasProcessed.current = true;

    const completeWithTokens = async (accessToken: string, refreshToken: string, expiresIn: number) => {
      const profile = await authApi.me(accessToken);
      clearCachedUserData();

      setAccessTokenCookie(accessToken, expiresIn);
      setUser(
        {
          id: profile.sub,
          email: profile.email,
          username: profile.username,
          rank: profile.rank as any,
          xp: 0,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
        { accessToken, refreshToken, expiresIn },
      );
      scheduleGlobalRefresh(expiresIn);
      router.replace('/dashboard');
    };

    const run = async () => {
      if (code) {
        const exchanged = await authApi.exchangeOAuthCode(code);
        await completeWithTokens(exchanged.accessToken, exchanged.refreshToken, exchanged.expiresIn);
        return;
      }

      // Legacy #hash fallback
      const accessToken  = hashParams.get('accessToken');
      const refreshToken = hashParams.get('refreshToken');
      const expiresIn    = hashParams.get('expiresIn');
      const expiresNum   = expiresIn ? parseInt(expiresIn, 10) : NaN;
      if (!accessToken || !refreshToken || !Number.isFinite(expiresNum)) {
        clearAccessTokenCookie();
        router.replace('/login?error=InvalidOAuthTokens');
        return;
      }
      await completeWithTokens(accessToken, refreshToken, expiresNum);
    };

    run().catch((err) => {
      console.error('Failed to complete OAuth sign-in', err);
      clearAccessTokenCookie();
      router.replace('/login?error=OAuthProfileFetchFailed');
    });
  }, [isHydrated, router, setUser]);

  return (
    <div className="glass rounded-2xl p-12 flex flex-col items-center justify-center gap-6 animate-fade-in text-center min-h-[300px]">
      <div className="w-8 h-8 border-2 border-violet/40 border-t-violet rounded-full animate-spin" />
      <p className="text-muted text-sm font-mono animate-pulse">Authenticating...</p>
    </div>
  );
}
