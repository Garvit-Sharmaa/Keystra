'use client';
import { useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { useUserStore } from '@/store/userStore';
import { useAnalyticsStore } from '@/store/analyticsStore';
import { useKeyboardStore } from '@/store/keyboardStore';
import { authApi } from '@/lib/api';
import {
  setAccessTokenCookie,
  clearAccessTokenCookie,
  scheduleGlobalRefresh,
} from '@/hooks/useAuth';

export default function OAuthCallbackPage() {
  const router     = useRouter();
  const isHydrated = useUserStore((s) => s.isHydrated);
  const setUser    = useUserStore((s) => s.setUser);

  const hasProcessed = useRef(false);

  useEffect(() => {
    if (!isHydrated || hasProcessed.current) return;

    const hash   = window.location.hash.substring(1);
    const params = new URLSearchParams(hash);

    // Strip tokens from browser URL/history immediately
    if (window.location.hash) {
      window.history.replaceState(null, '', window.location.pathname);
    }

    const accessToken  = params.get('accessToken');
    const refreshToken = params.get('refreshToken');
    const expiresIn    = params.get('expiresIn');
    const expiresNum   = expiresIn ? parseInt(expiresIn, 10) : NaN;

    if (!accessToken || !refreshToken || !Number.isFinite(expiresNum)) {
      clearAccessTokenCookie();
      router.replace('/login?error=InvalidOAuthTokens');
      return;
    }

    hasProcessed.current = true;

    // Verify token via /me BEFORE setting cookie or persisting auth state
    authApi.me(accessToken).then((profile) => {
      useAnalyticsStore.getState().invalidate();
      useAnalyticsStore.getState().setWeakKeys([]);
      useAnalyticsStore.setState({ todaySessions: 0, todayXp: 0 });
      useKeyboardStore.setState({ heatmapData: {} });

      setAccessTokenCookie(accessToken);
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
        {
          accessToken,
          refreshToken,
          expiresIn: expiresNum,
        },
      );
      scheduleGlobalRefresh(expiresNum, refreshToken);
      router.replace('/dashboard');
    }).catch((err) => {
      console.error('Failed to fetch OAuth user profile', err);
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
