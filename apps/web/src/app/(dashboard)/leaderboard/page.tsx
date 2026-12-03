'use client';

import React, { useEffect, useState } from 'react';
import { Crown, Flame, Zap, Sparkles } from 'lucide-react';
import { useUserStore, selectTokens } from '@/store/userStore';
import { analyticsApi, type LeaderboardEntry } from '@/lib/api';
import { RANK_COLORS, type UserRank } from '@keystra/shared';

type TabId = 'all-wpm' | 'daily-wpm' | 'all-xp';

export default function LeaderboardPage() {
  const tokens = useUserStore(selectTokens);
  const [tab,       setTab]       = useState<TabId>('all-wpm');
  const [entries,   setEntries]   = useState<LeaderboardEntry[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error,     setError]     = useState('');

  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    setError('');

    const period = tab === 'daily-wpm' ? 'daily' : 'all';
    const metric = tab === 'all-xp' ? 'xp' : 'wpm';

    analyticsApi.leaderboard(period, metric, tokens?.accessToken)
      .then((res) => {
        if (!cancelled) setEntries(res.entries);
      })
      .catch((err: Error) => {
        if (!cancelled) setError(err.message);
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => { cancelled = true; };
  }, [tab, tokens?.accessToken]);

  return (
    <div className="w-full max-w-4xl mx-auto px-4 py-10 flex flex-col gap-6 animate-fade-in">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <Crown size={20} className="text-amber-500" />
            <h1 className="text-2xl font-semibold font-mono text-correct">Leaderboard</h1>
          </div>
          <p className="text-xs font-mono text-muted mt-1">
            Top verified typists across Keystra
          </p>
        </div>

        <div className="flex items-center gap-1 bg-surface-2 border border-surface-3 rounded-xl p-1 font-mono text-xs">
          {([
            { id: 'all-wpm',   label: 'All-Time WPM', icon: Zap },
            { id: 'daily-wpm', label: 'Daily WPM',    icon: Flame },
            { id: 'all-xp',    label: 'Top XP',       icon: Sparkles },
          ] as const).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition-all ${
                tab === id
                  ? 'bg-violet/20 text-violet-light border border-violet/30'
                  : 'text-untyped hover:text-muted'
              }`}
            >
              <Icon size={12} />
              {label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-incorrect/10 border border-incorrect/30 text-incorrect font-mono text-sm">
          {error}
        </div>
      )}

      <div className="rounded-2xl bg-surface-1 border border-surface-3 overflow-hidden shadow-card">
        <div className="grid grid-cols-12 px-5 py-3 bg-surface-2/70 border-b border-surface-3 text-[10px] font-mono uppercase tracking-wider text-untyped">
          <span className="col-span-1">#</span>
          <span className="col-span-4">Typist</span>
          <span className="col-span-2 text-right">WPM</span>
          <span className="col-span-2 text-right">Acc</span>
          <span className="col-span-3 text-right">Rank / XP</span>
        </div>

        {isLoading ? (
          <div className="p-5 flex flex-col gap-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="h-10 rounded-lg bg-surface-2 animate-pulse" />
            ))}
          </div>
        ) : entries.length === 0 ? (
          <div className="p-10 text-center font-mono text-sm text-muted">
            No sessions recorded for this period yet. Be the first on the board!
          </div>
        ) : (
          <div className="divide-y divide-surface-2">
            {entries.map((row) => {
              const rankColor = RANK_COLORS[row.tier as UserRank] ?? '#a78bfa';
              return (
                <div
                  key={row.userId}
                  className={`grid grid-cols-12 items-center px-5 py-3 font-mono text-sm transition-colors ${
                    row.isCurrentUser ? 'bg-violet/10' : 'hover:bg-surface-2/40'
                  }`}
                >
                  <span className={`col-span-1 font-bold ${
                    row.position === 1 ? 'text-amber-500'
                    : row.position === 2 ? 'text-slate-400'
                    : row.position === 3 ? 'text-amber-700'
                    : 'text-untyped'
                  }`}>
                    {row.position}
                  </span>
                  <div className="col-span-4 flex items-center gap-2 truncate">
                    <span className="font-semibold text-correct truncate">{row.username}</span>
                    {row.isCurrentUser && (
                      <span className="text-[9px] px-1.5 py-0.5 rounded bg-violet/20 text-violet-light">you</span>
                    )}
                  </div>
                  <span className="col-span-2 text-right font-bold text-violet-light tabular-nums">
                    {row.wpm}
                  </span>
                  <span className="col-span-2 text-right text-muted tabular-nums">
                    {row.accuracy}%
                  </span>
                  <div className="col-span-3 flex items-center justify-end gap-2">
                    <span
                      className="text-[10px] capitalize font-semibold"
                      style={{ color: rankColor }}
                    >
                      {row.tier}
                    </span>
                    <span className="text-xs text-muted tabular-nums">
                      {row.xp.toLocaleString()} XP
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
