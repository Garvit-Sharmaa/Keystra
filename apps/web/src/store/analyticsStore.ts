'use client';
import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import type { DashboardData, WeakKeyAnalysis, KeystrokeEvent } from '@keystra/shared';

export interface BigramStat {
  errors:         number;
  total:          number;
  totalLatencyMs: number;
}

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
  bigramStats:   Record<string, BigramStat>;

  setDashboard:    (data: DashboardData) => void;
  setWeakKeys:     (keys: WeakKeyAnalysis[]) => void;
  setLoading:      (v: boolean) => void;
  invalidate:      () => void;
  resetToday:      () => void;
  addTodaySession: (xpEarned: number) => void;
  recordBigrams:   (events: KeystrokeEvent[]) => void;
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
      bigramStats:   {},

      setDashboard: (data)  => set({ dashboard: data, lastFetched: Date.now(), isLoading: false }),
      setWeakKeys:  (keys)  => set({ weakKeys: keys }),
      setLoading:   (v)     => set({ isLoading: v }),
      invalidate:   ()      => set({ dashboard: null, lastFetched: null }),
      resetToday:   ()      => set({ todayDate: todayStr(), todaySessions: 0, todayXp: 0 }),

      addTodaySession: (xpEarned: number) => {
        const today = todayStr();
        const prev  = get();
        if (prev.todayDate !== today) {
          set({ todayDate: today, todaySessions: 1, todayXp: xpEarned });
        } else {
          set({ todaySessions: prev.todaySessions + 1, todayXp: prev.todayXp + xpEarned });
        }
      },

      recordBigrams: (events: KeystrokeEvent[]) => {
        if (!events || events.length < 2) return;
        const next: Record<string, BigramStat> = { ...get().bigramStats };
        for (let i = 1; i < events.length; i++) {
          const prevChar = events[i - 1]?.expectedKey?.toLowerCase();
          const currChar = events[i]?.expectedKey?.toLowerCase();
          if (!prevChar || !currChar) continue;
          if (!/^[a-z]$/.test(prevChar) || !/^[a-z]$/.test(currChar)) continue;
          const pair = `${prevChar}${currChar}`;
          const cur  = next[pair] ?? { errors: 0, total: 0, totalLatencyMs: 0 };
          next[pair] = {
            errors:         cur.errors + (events[i]!.isCorrect ? 0 : 1),
            total:          cur.total + 1,
            totalLatencyMs: cur.totalLatencyMs + Math.min(2000, events[i]!.latencyMs),
          };
        }
        // Cap stored pairs to 150 most sampled so localStorage stays tiny
        const entries = Object.entries(next);
        if (entries.length > 150) {
          entries.sort((a, b) => b[1].total - a[1].total);
          set({ bigramStats: Object.fromEntries(entries.slice(0, 150)) });
        } else {
          set({ bigramStats: next });
        }
      },
    }),
    {
      name:    'keystra-analytics-today',
      storage: createJSONStorage(() => localStorage),
      partialize: (s) => ({
        todayDate:     s.todayDate,
        todaySessions: s.todaySessions,
        todayXp:       s.todayXp,
        bigramStats:   s.bigramStats,
      }),
      onRehydrateStorage: () => (state) => {
        if (state && state.todayDate !== todayStr()) {
          state.resetToday();
        }
      },
    },
  ),
);
