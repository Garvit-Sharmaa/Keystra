'use client';
import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import type { User, AuthTokens, UserStatistics } from '@keystra/shared';

interface UserState {
  user:       User | null;
  tokens:     AuthTokens | null;
  stats:      UserStatistics | null;
  isLoading:  boolean;
  isHydrated: boolean;

  setUser:            (user: User, tokens: AuthTokens) => void;
  setTokens:          (tokens: AuthTokens) => void;
  updateUserProgress: (patch: { xp?: number; rank?: string }) => void;
  setStats:           (stats: UserStatistics) => void;
  setLoading:         (v: boolean) => void;
  logout:             () => void;
  setHydrated:        (v: boolean) => void;
}

function clearCookieSafe() {
  if (typeof document === 'undefined') return;
  const isSecure = window.location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `accessToken=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Lax${isSecure}`;
}

export const useUserStore = create<UserState>()(
  persist(
    (set) => ({
      user:       null,
      tokens:     null,
      stats:      null,
      isLoading:  false,
      isHydrated: false,

      setUser:   (user, tokens) => set({ user, tokens, isLoading: false }),
      setTokens: (tokens)       => set({ tokens }),
      updateUserProgress: ({ xp, rank }) =>
        set((s) => {
          if (!s.user) return s;
          return {
            user: {
              ...s.user,
              ...(xp !== undefined ? { xp } : {}),
              ...(rank !== undefined ? { rank: rank as User['rank'] } : {}),
            },
          };
        }),
      setStats:    (stats) => set({ stats }),
      setLoading:  (v)     => set({ isLoading: v }),
      setHydrated: (v)     => set({ isHydrated: v }),
      logout: () => {
        set({ user: null, tokens: null, stats: null });
        clearCookieSafe();
        // Defer clearStorage so calling logout() during synchronous rehydration never hits TDZ
        queueMicrotask(() => {
          try { useUserStore.persist.clearStorage(); } catch { /* SSR / private-mode guard */ }
        });
      },
    }),
    {
      name:    'keystra-user',
      storage: createJSONStorage(() => localStorage),
      partialize: (s) => ({ user: s.user, tokens: s.tokens }),
      onRehydrateStorage: () => (state, error) => {
        // NEVER reference `useUserStore` synchronously here (Temporal Dead Zone during create()).
        // Hydration readiness (`isHydrated`) is flipped safely in useAuthLifecycle's client useEffect
        // so SSR first render matches client first render and blocked localStorage never hangs.
        if (state && (error || (state.user && !state.user.id))) {
          state.logout();
        }
      },
    },
  ),
);

// Selectors
export const selectUser      = (s: UserState) => s.user;
export const selectTokens    = (s: UserState) => s.tokens;
export const selectIsAuthed  = (s: UserState) => !!s.user;
export const selectUserStats = (s: UserState) => s.stats;
