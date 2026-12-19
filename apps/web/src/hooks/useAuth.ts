'use client';

import { useCallback, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useUserStore } from '@/store/userStore';
import { useAnalyticsStore } from '@/store/analyticsStore';
import { useKeyboardStore } from '@/store/keyboardStore';
import { useTypingStore } from '@/store/typingStore';
import { authApi, ApiError, registerTokenRefresher } from '@/lib/api';

// Module-level singleton refs prevent duplicate refresh chains across callers & tabs
let globalRefreshTimer: ReturnType<typeof setTimeout> | null = null;
let inFlightRefresh: Promise<string | null> | null = null;
let globalAuthFailureHandler: (() => void) | null = null;

const PROTECTED_PATHS   = ['/profile', '/achievements'];
const REFRESH_LOCK_KEY  = 'keystra-refresh-lock';
const REFRESH_LOCK_TTL  = 8_000;

function isProtectedPath(pathname: string): boolean {
  return PROTECTED_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

export function sanitizeNextPath(raw: string | null | undefined, fallback = '/dashboard'): string {
  if (!raw || typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.startsWith('/\\')) {
    return fallback;
  }
  return trimmed;
}

/** Decode JWT exp claim (ms) without external deps — returns null if malformed. */
function getJwtExpiryMs(token: string | undefined): number | null {
  if (!token) return null;
  try {
    const parts = token.split('.');
    if (parts.length < 2) return null;
    const base64 = parts[1]!.replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=');
    const payload = JSON.parse(atob(padded)) as { exp?: number };
    return typeof payload.exp === 'number' ? payload.exp * 1000 : null;
  } catch {
    return null;
  }
}

export function setAccessTokenCookie(token: string, expiresInSec?: number) {
  if (typeof document === 'undefined') return;
  const isSecure = window.location.protocol === 'https:' ? '; Secure' : '';
  const expMs    = getJwtExpiryMs(token);
  const maxAge   = expMs
    ? Math.max(60, Math.floor((expMs - Date.now()) / 1000))
    : Math.max(60, Math.floor(expiresInSec ?? 900));
  document.cookie = `accessToken=${token}; path=/; max-age=${maxAge}; SameSite=Lax${isSecure}`;
}

export function clearAccessTokenCookie() {
  if (typeof document === 'undefined') return;
  const isSecure = window.location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `accessToken=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Lax${isSecure}`;
}

export function clearCachedUserData() {
  useAnalyticsStore.getState().invalidate();
  useAnalyticsStore.getState().setWeakKeys([]);
  useAnalyticsStore.setState({ todaySessions: 0, todayXp: 0, bigramStats: {} });
  try { useAnalyticsStore.persist.clearStorage(); } catch { /* SSR guard */ }
  useKeyboardStore.setState({ heatmapData: {}, rawHeatmapEntries: [] });
  useTypingStore.getState().resetSession();
}

export function clearGlobalRefreshTimer() {
  if (globalRefreshTimer) {
    clearTimeout(globalRefreshTimer);
    globalRefreshTimer = null;
  }
}

function readLatestTokensFromStorage() {
  if (typeof window === 'undefined') return useUserStore.getState().tokens;
  try {
    const raw = localStorage.getItem('keystra-user');
    if (raw) {
      const parsed = JSON.parse(raw) as { state?: { tokens?: { accessToken: string; refreshToken: string; expiresIn: number } | null } };
      if (parsed?.state?.tokens?.refreshToken) {
        return parsed.state.tokens;
      }
    }
  } catch { /* ignore */ }
  return useUserStore.getState().tokens;
}

export function scheduleGlobalRefresh(expiresIn: number) {
  clearGlobalRefreshTimer();
  const delay = Math.max((expiresIn - 60) * 1000, 10_000);
  globalRefreshTimer = setTimeout(() => {
    void executeTokenRefresh();
  }, delay);
}

/**
 * Single-flight, cross-tab-safe refresh token rotation.
 * Always reads the freshest refreshToken from store/localStorage (never a stale closure).
 */
export async function executeTokenRefresh(): Promise<string | null> {
  if (inFlightRefresh) return inFlightRefresh;

  inFlightRefresh = (async () => {
    // Check if another tab is actively rotating right now; if so, wait briefly and adopt its fresh token
    if (typeof window !== 'undefined') {
      try {
        const lockTs = Number(localStorage.getItem(REFRESH_LOCK_KEY) ?? 0);
        if (lockTs && Date.now() - lockTs < REFRESH_LOCK_TTL) {
          await new Promise((r) => setTimeout(r, 900));
          const adopted = readLatestTokensFromStorage();
          if (adopted?.accessToken) {
            const expMs = getJwtExpiryMs(adopted.accessToken);
            if (!expMs || expMs - Date.now() > 45_000) {
              useUserStore.getState().setTokens(adopted);
              setAccessTokenCookie(adopted.accessToken, adopted.expiresIn);
              scheduleGlobalRefresh(adopted.expiresIn);
              return adopted.accessToken;
            }
          }
        }
        localStorage.setItem(REFRESH_LOCK_KEY, String(Date.now()));
      } catch { /* ignore storage errors */ }
    }

    const latestTokens = readLatestTokensFromStorage();
    const refreshToken = latestTokens?.refreshToken;
    if (!refreshToken) return null;

    try {
      const newTokens = await authApi.refresh(refreshToken);

      // Persist rotated tokens IMMEDIATELY before calling /me so a transient /me error never loses RT2
      useUserStore.getState().setTokens(newTokens);
      setAccessTokenCookie(newTokens.accessToken, newTokens.expiresIn);
      scheduleGlobalRefresh(newTokens.expiresIn);

      try {
        const profile = await authApi.me(newTokens.accessToken);
        const currentUser = useUserStore.getState().user;
        useUserStore.getState().setUser(
          currentUser
            ? {
                ...currentUser,
                id:       profile.sub,
                email:    profile.email,
                username: profile.username,
                rank:     profile.rank as any,
              }
            : {
                id:        profile.sub,
                email:     profile.email,
                username:  profile.username,
                rank:      profile.rank as any,
                xp:        0,
                createdAt: new Date(),
                updatedAt: new Date(),
              },
          newTokens,
        );
      } catch {
        // Non-fatal: tokens are already rotated & saved
      }

      return newTokens.accessToken;
    } catch (err) {
      // Only log out on explicit auth rejection (401/403), NOT on offline/5xx errors
      const status = err instanceof ApiError ? err.status : (err as { status?: number })?.status;
      if (status === 401 || status === 403) {
        clearGlobalRefreshTimer();
        clearCachedUserData();
        useUserStore.getState().logout();
        clearAccessTokenCookie();
        globalAuthFailureHandler?.();
      } else {
        // Retry softly in 30s on transient network hiccup
        scheduleGlobalRefresh(90);
      }
      return null;
    } finally {
      if (typeof window !== 'undefined') {
        try { localStorage.removeItem(REFRESH_LOCK_KEY); } catch { /* ignore */ }
      }
    }
  })().finally(() => {
    inFlightRefresh = null;
  });

  return inFlightRefresh;
}

/**
 * Mounted ONCE inside AuthProvider to manage hydration, cross-tab sync, and 401 retries.
 */
export function useAuthLifecycle() {
  const router     = useRouter();
  const isHydrated = useUserStore((s) => s.isHydrated);

  // Mark userStore hydrated strictly on the client after mount:
  //  1) Avoids Zustand persist TDZ crash inside onRehydrateStorage
  //  2) Guarantees SSR HTML (isHydrated=false) matches client initial render (zero hydration mismatch)
  //  3) Fallback timer ensures blocked/private-mode localStorage never hangs on Loading…
  useEffect(() => {
    const mark = () => {
      if (!useUserStore.getState().isHydrated) {
        useUserStore.getState().setHydrated(true);
      }
    };
    const persistApi = useUserStore.persist;
    if (!persistApi || persistApi.hasHydrated()) {
      mark();
      return;
    }
    const unsub    = persistApi.onFinishHydration(mark);
    const fallback = window.setTimeout(mark, 50);
    return () => {
      unsub();
      window.clearTimeout(fallback);
    };
  }, []);

  const handleFailureRedirect = useCallback(() => {
    if (typeof window !== 'undefined' && isProtectedPath(window.location.pathname)) {
      const next = encodeURIComponent(window.location.pathname + window.location.search);
      router.push(`/login?next=${next}`);
    }
  }, [router]);

  useEffect(() => {
    globalAuthFailureHandler = handleFailureRedirect;
    registerTokenRefresher(executeTokenRefresh);
    return () => {
      globalAuthFailureHandler = null;
      registerTokenRefresher(null);
    };
  }, [handleFailureRedirect]);

  // Cross-tab token & logout sync via localStorage storage events
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== 'keystra-user') return;
      if (!e.newValue) {
        clearGlobalRefreshTimer();
        clearCachedUserData();
        useUserStore.setState({ user: null, tokens: null, stats: null });
        clearAccessTokenCookie();
        handleFailureRedirect();
        return;
      }
      try {
        const parsed = JSON.parse(e.newValue) as { state?: { user?: any; tokens?: any } };
        const nextUser   = parsed?.state?.user ?? null;
        const nextTokens = parsed?.state?.tokens ?? null;
        useUserStore.setState({ user: nextUser, tokens: nextTokens });
        if (nextTokens?.accessToken) {
          setAccessTokenCookie(nextTokens.accessToken, nextTokens.expiresIn);
          const expMs = getJwtExpiryMs(nextTokens.accessToken);
          const remSec = expMs ? Math.max(60, Math.floor((expMs - Date.now()) / 1000)) : nextTokens.expiresIn;
          scheduleGlobalRefresh(remSec);
        } else {
          clearGlobalRefreshTimer();
          clearAccessTokenCookie();
        }
      } catch { /* ignore */ }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [handleFailureRedirect]);

  useEffect(() => {
    if (!isHydrated) return;

    // Never race against OAuthCallbackPage exchanging a fresh ?code=
    if (typeof window !== 'undefined' && window.location.pathname.startsWith('/oauth/callback')) {
      return;
    }

    const tokens = useUserStore.getState().tokens;
    if (!tokens?.refreshToken) {
      clearAccessTokenCookie();
      return;
    }

    // Only rotate immediately if access token is expired or within 90s of expiry
    const expMs = getJwtExpiryMs(tokens.accessToken);
    const remainingSec = expMs ? Math.floor((expMs - Date.now()) / 1000) : 0;

    if (remainingSec > 90) {
      setAccessTokenCookie(tokens.accessToken, remainingSec);
      scheduleGlobalRefresh(remainingSec);
    } else {
      void executeTokenRefresh();
    }

    return () => {
      clearGlobalRefreshTimer();
    };
  }, [isHydrated]);

  useEffect(() => {
    const handleUnauthorized = () => {
      const currentTokens = readLatestTokensFromStorage();
      if (currentTokens?.refreshToken) {
        void executeTokenRefresh();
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

  const login = useCallback(async (email: string, password: string, nextPath?: string) => {
    setLoading(true);
    try {
      const result  = await authApi.login({ email, password });
      const profile = await authApi.me(result.accessToken);
      clearCachedUserData();
      setAccessTokenCookie(result.accessToken, result.expiresIn);
      setUser(
        {
          id: profile.sub, email: profile.email, username: profile.username,
          rank: profile.rank as any, xp: 0, createdAt: new Date(), updatedAt: new Date(),
        },
        result,
      );
      scheduleGlobalRefresh(result.expiresIn);
      router.push(sanitizeNextPath(nextPath, '/dashboard'));
    } finally {
      setLoading(false);
    }
  }, [setUser, setLoading, router]);

  const register = useCallback(async (
    email: string, username: string, password: string, nextPath?: string,
  ) => {
    setLoading(true);
    try {
      const result  = await authApi.register({ email, username, password });
      const profile = await authApi.me(result.accessToken);
      clearCachedUserData();
      setAccessTokenCookie(result.accessToken, result.expiresIn);
      setUser(
        {
          id: profile.sub, email: profile.email, username: profile.username,
          rank: profile.rank as any, xp: 0, createdAt: new Date(), updatedAt: new Date(),
        },
        result,
      );
      scheduleGlobalRefresh(result.expiresIn);
      router.push(sanitizeNextPath(nextPath, '/dashboard'));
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
