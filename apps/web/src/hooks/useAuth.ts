'use client';

import { useCallback, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useUserStore } from '@/store/userStore';
import { useAnalyticsStore } from '@/store/analyticsStore';
import { useKeyboardStore } from '@/store/keyboardStore';
import { authApi } from '@/lib/api';

// Module-level singleton refs prevent duplicate refresh chains across multiple hook callers
let globalRefreshTimer: ReturnType<typeof setTimeout> | null = null;
let globalIsRefreshing = false;

const PUBLIC_PATHS = ['/', '/practice', '/learn', '/login', '/register', '/oauth/callback'];

function isPublicPath(pathname: string): boolean {
  return PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

export function setAccessTokenCookie(token: string) {
  if (typeof document === 'undefined') return;
  const isSecure = window.location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `accessToken=${token}; path=/; max-age=604800; SameSite=Lax${isSecure}`;
}

export function clearAccessTokenCookie() {
  if (typeof document === 'undefined') return;
  const isSecure = window.location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `accessToken=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Lax${isSecure}`;
}

function clearCachedUserData() {
  useAnalyticsStore.getState().invalidate();
  useAnalyticsStore.getState().setWeakKeys([]);
  useAnalyticsStore.setState({ todaySessions: 0, todayXp: 0 });
  useKeyboardStore.setState({ heatmapData: {} });
}

export function clearGlobalRefreshTimer() {
  if (globalRefreshTimer) {
    clearTimeout(globalRefreshTimer);
    globalRefreshTimer = null;
  }
}

export function scheduleGlobalRefresh(
  expiresIn: number,
  refreshToken: string,
  onAuthFailure?: () => void,
) {
  clearGlobalRefreshTimer();
  const delay = Math.max((expiresIn - 60) * 1000, 5000);
  globalRefreshTimer = setTimeout(() => {
    void executeTokenRefresh(refreshToken, onAuthFailure);
  }, delay);
}

async function executeTokenRefresh(
  refreshToken: string,
  onAuthFailure?: () => void,
) {
  if (globalIsRefreshing) return;
  globalIsRefreshing = true;
  try {
    const newTokens = await authApi.refresh(refreshToken);
    setAccessTokenCookie(newTokens.accessToken);
    const profile = await authApi.me(newTokens.accessToken);
    const currentUser = useUserStore.getState().user;
    useUserStore.getState().setUser(
      currentUser
        ? {
            ...currentUser,
            id: profile.sub,
            email: profile.email,
            username: profile.username,
            rank: profile.rank as any,
          }
        : {
            id: profile.sub,
            email: profile.email,
            username: profile.username,
            rank: profile.rank as any,
            xp: 0,
            createdAt: new Date(),
            updatedAt: new Date(),
          },
      newTokens,
    );
    scheduleGlobalRefresh(newTokens.expiresIn, newTokens.refreshToken, onAuthFailure);
  } catch {
    clearGlobalRefreshTimer();
    clearCachedUserData();
    useUserStore.getState().logout();
    clearAccessTokenCookie();
    onAuthFailure?.();
  } finally {
    globalIsRefreshing = false;
  }
}

/**
 * Mounted ONCE inside AuthProvider to manage hydration refresh and global 401 handling.
 */
export function useAuthLifecycle() {
  const router     = useRouter();
  const isHydrated = useUserStore((s) => s.isHydrated);

  const handleFailureRedirect = useCallback(() => {
    if (typeof window !== 'undefined' && !isPublicPath(window.location.pathname)) {
      router.push('/login');
    }
  }, [router]);

  useEffect(() => {
    if (!isHydrated) return;

    const refreshToken = useUserStore.getState().tokens?.refreshToken;
    if (!refreshToken) {
      clearAccessTokenCookie();
      return;
    }

    void executeTokenRefresh(refreshToken, handleFailureRedirect);

    return () => {
      clearGlobalRefreshTimer();
    };
  }, [isHydrated, handleFailureRedirect]);

  useEffect(() => {
    const handleUnauthorized = () => {
      if (globalIsRefreshing) return;
      const currentTokens = useUserStore.getState().tokens;
      if (currentTokens?.refreshToken) {
        void executeTokenRefresh(currentTokens.refreshToken, handleFailureRedirect);
      } else {
        clearGlobalRefreshTimer();
        clearCachedUserData();
        useUserStore.getState().logout();
        clearAccessTokenCookie();
        handleFailureRedirect();
      }
    };
    window.addEventListener('auth:401', handleUnauthorized);
    return () => window.removeEventListener('auth:401', handleUnauthorized);
  }, [handleFailureRedirect]);
}

export function useAuth() {
  const router      = useRouter();
  const user        = useUserStore((s) => s.user);
  const tokens      = useUserStore((s) => s.tokens);
  const setUser     = useUserStore((s) => s.setUser);
  const setLoading  = useUserStore((s) => s.setLoading);
  const storeLogout = useUserStore((s) => s.logout);

  const login = useCallback(async (email: string, password: string) => {
    setLoading(true);
    try {
      const result = await authApi.login({ email, password });
      const profile = await authApi.me(result.accessToken);
      clearCachedUserData();
      setAccessTokenCookie(result.accessToken);
      setUser(
        {
          id: profile.sub, email: profile.email, username: profile.username,
          rank: profile.rank as any, xp: 0, createdAt: new Date(), updatedAt: new Date(),
        },
        result,
      );
      scheduleGlobalRefresh(result.expiresIn, result.refreshToken);
      router.push('/dashboard');
    } finally {
      setLoading(false);
    }
  }, [setUser, setLoading, router]);

  const register = useCallback(async (
    email: string, username: string, password: string,
  ) => {
    setLoading(true);
    try {
      const result = await authApi.register({ email, username, password });
      const profile = await authApi.me(result.accessToken);
      clearCachedUserData();
      setAccessTokenCookie(result.accessToken);
      setUser(
        {
          id: profile.sub, email: profile.email, username: profile.username,
          rank: profile.rank as any, xp: 0, createdAt: new Date(), updatedAt: new Date(),
        },
        result,
      );
      scheduleGlobalRefresh(result.expiresIn, result.refreshToken);
      router.push('/dashboard');
    } finally {
      setLoading(false);
    }
  }, [setUser, setLoading, router]);

  const logout = useCallback(() => {
    const rt = useUserStore.getState().tokens?.refreshToken;
    if (rt) {
      void authApi.logout(rt).catch(() => {});
    }
    clearGlobalRefreshTimer();
    clearCachedUserData();
    storeLogout();
    clearAccessTokenCookie();
    router.push('/login');
  }, [storeLogout, router]);

  return {
    user,
    tokens,
    isAuthenticated: !!user && !!tokens?.accessToken,
    login,
    register,
    logout,
  };
}
