'use client';
import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import type { DashboardData, WeakKeyAnalysis } from '@keystra/shared';

/** Local calendar date string: 'YYYY-MM-DD' */
function todayStr(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

interface AnalyticsState {
  dashboard:   DashboardData | null;
  weakKeys:    WeakKeyAnalysis[];
  isLoading:   boolean;
  lastFetched: number | null;

  todayDate:    string;    // 'YYYY-MM-DD' — when this != todayStr() the counts reset
  todaySessions: number;
  todayXp:       number;

  setDashboard:    (data: DashboardData) => void;
  setWeakKeys:     (keys: WeakKeyAnalysis[]) => void;
  setLoading:      (v: boolean) => void;
  invalidate:      () => void;
  addTodaySession: (xpEarned: number) => void;
}

export const useAnalyticsStore = create<AnalyticsState>()(
  persist(
    (set, get) => ({
      dashboard:    null,
      weakKeys:     [],
      isLoading:    false,
      lastFetched:  null,
      todayDate:    todayStr(),
      todaySessions: 0,
      todayXp:       0,

      setDashboard: (data)  => set({ dashboard: data, lastFetched: Date.now(), isLoading: false }),
      setWeakKeys:  (keys)  => set({ weakKeys: keys }),
      setLoading:   (v)     => set({ isLoading: v }),
      invalidate:   ()      => set({ dashboard: null, lastFetched: null }),

      addTodaySession: (xpEarned: number) => {
        const today = todayStr();
        const prev  = get();
        // Auto-reset counts if the day has rolled over
        if (prev.todayDate !== today) {
          set({ todayDate: today, todaySessions: 1, todayXp: xpEarned });
        } else {
          set({ todaySessions: prev.todaySessions + 1, todayXp: prev.todayXp + xpEarned });
        }
      },
    }),
    {
      name:    'keystra-analytics-today',
      storage: createJSONStorage(() => localStorage),
      // Only persist today's forge stats — not the full dashboard cache
      partialize: (s) => ({
        todayDate:     s.todayDate,
        todaySessions: s.todaySessions,
        todayXp:       s.todayXp,
      }),
      onRehydrateStorage: () => (state) => {
        if (state && state.todayDate !== todayStr()) {
          useAnalyticsStore.setState({
            todayDate:     todayStr(),
            todaySessions: 0,
            todayXp:       0,
          });
        }
      },
    },
  ),
);
