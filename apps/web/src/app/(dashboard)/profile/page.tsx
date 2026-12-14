'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { User, Clock, History, RefreshCw } from 'lucide-react';
import { useUserStore, selectTokens, selectUser } from '@/store/userStore';
import { sessionsApi, analyticsApi, type SessionHistoryItem } from '@/lib/api';
import { XpBar } from '@/components/dashboard/StatCard';
import type { UserRank } from '@keystra/shared';

const PAGE_SIZE = 20;

export default function ProfilePage() {
  const tokens = useUserStore(selectTokens);
  const user   = useUserStore(selectUser);

  const [sessions,  setSessions]  = useState<SessionHistoryItem[]>([]);
  const [xp,        setXp]        = useState(0);
  const [rank,      setRank]      = useState<UserRank>('bronze');
  const [streak,    setStreak]    = useState(0);
  const [offset,    setOffset]    = useState(0);
  const [hasMore,   setHasMore]   = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [error,     setError]     = useState('');

  // Load summary stats once per auth token (not re-fetched on pagination)
  useEffect(() => {
    if (!tokens?.accessToken) return;
    let cancelled = false;
    analyticsApi
      .dashboard(tokens.accessToken)
      .then((dash) => {
        if (cancelled) return;
        setXp(dash.stats.xp);
        setRank((dash.stats.rank as UserRank) || 'bronze');
        setStreak(dash.stats.streakDays);
      })
      .catch((err) => {
        if (!cancelled) setError(err?.message ?? 'Failed to load profile stats');
      });
    return () => { cancelled = true; };
  }, [tokens?.accessToken]);

  const loadHistory = useCallback(async () => {
    if (!tokens?.accessToken) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setError('');
    try {
      // Request PAGE_SIZE + 1 so exact multiples of 20 never show a false "Next" page
      const hist = await sessionsApi.list(tokens.accessToken, PAGE_SIZE + 1, offset);
      setHasMore(hist.length > PAGE_SIZE);
      setSessions(hist.slice(0, PAGE_SIZE));
    } catch (err: any) {
      setError(err?.message ?? 'Failed to load session history');
    } finally {
      setIsLoading(false);
    }
  }, [tokens?.accessToken, offset]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  if (!user) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-16 text-center flex flex-col items-center gap-4">
        <User size={32} className="text-violet-light" />
        <h1 className="text-2xl font-mono font-semibold text-correct">Profile</h1>
        <p className="text-sm font-mono text-muted">Sign in to view your session history and rank.</p>
        <Link href="/login" className="classic-btn px-5 py-2.5 rounded-xl font-mono text-sm">
          Sign in →
        </Link>
      </div>
    );
  }

  return (
    <div className="w-full max-w-4xl mx-auto px-4 py-10 flex flex-col gap-6 animate-fade-in">
      {error && (
        <div
          className="flex items-center justify-between gap-3 rounded-xl bg-incorrect/10 border border-incorrect/30 px-4 py-3 font-mono text-xs text-incorrect"
          role="alert"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void loadHistory()}
            className="flex items-center gap-1 underline hover:opacity-80"
          >
            <RefreshCw size={12} /> retry
          </button>
        </div>
      )}

      {/* Header Card */}
      <div className="rounded-2xl bg-surface-1 border border-surface-3 p-6 shadow-card flex flex-col gap-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-violet/15 border border-violet/30 flex items-center justify-center font-mono text-lg font-bold text-violet-light">
              {user.username.slice(0, 2).toUpperCase()}
            </div>
            <div>
              <h1 className="text-xl font-mono font-bold text-correct">{user.username}</h1>
              <p className="text-xs font-mono text-muted">{user.email} · {streak}d streak</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Link
              href="/achievements"
              className="px-3 py-1.5 rounded-lg border border-surface-3 text-xs font-mono text-muted hover:text-correct"
            >
              Achievements
            </Link>
            <Link
              href="/settings"
              className="px-3 py-1.5 rounded-lg bg-violet/15 border border-violet/30 text-xs font-mono text-violet-light"
            >
              Settings
            </Link>
          </div>
        </div>

        <XpBar xp={xp} rank={rank} />
      </div>

      {/* Session History Table */}
      <div className="rounded-2xl bg-surface-1 border border-surface-3 overflow-hidden shadow-card">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-surface-3 bg-surface-2/60">
          <div className="flex items-center gap-2 font-mono text-xs font-semibold text-correct">
            <History size={14} className="text-violet-light" />
            Session History
          </div>
          <span className="text-[10px] font-mono text-untyped">Showing {sessions.length} sessions</span>
        </div>

        {isLoading ? (
          <div className="p-5 flex flex-col gap-2.5">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="h-9 rounded-lg bg-surface-2 animate-pulse" />
            ))}
          </div>
        ) : sessions.length === 0 ? (
          <div className="p-10 text-center font-mono text-sm text-muted">
            {offset > 0 ? (
              'No more sessions on this page.'
            ) : (
              <>
                No sessions yet — head to the <Link href="/practice" className="text-violet-light underline">Arena</Link> to log your first run!
              </>
            )}
          </div>
        ) : (
          <div className="divide-y divide-surface-2 font-mono text-xs">
            <div className="grid grid-cols-12 px-5 py-2 text-[10px] uppercase tracking-wider text-untyped bg-surface-2/30">
              <span className="col-span-2">WPM</span>
              <span className="col-span-2">Raw</span>
              <span className="col-span-2">Acc</span>
              <span className="col-span-2">Mode</span>
              <span className="col-span-2">Time</span>
              <span className="col-span-2 text-right">Date</span>
            </div>
            {sessions.map((s) => (
              <div key={s.id} className="grid grid-cols-12 items-center px-5 py-3 hover:bg-surface-2/40">
                <span className="col-span-2 font-bold text-violet-light tabular-nums">{s.wpm}</span>
                <span className="col-span-2 text-muted tabular-nums">{s.raw_wpm}</span>
                <span className="col-span-2 text-correct tabular-nums">{Math.round(Number(s.accuracy))}%</span>
                <span className="col-span-2 capitalize text-muted">{s.mode}</span>
                <span className="col-span-2 flex items-center gap-1 text-muted tabular-nums">
                  <Clock size={11} />{Math.round(s.duration_ms / 1000)}s
                </span>
                <span className="col-span-2 text-right text-untyped tabular-nums">
                  {new Date(s.completed_at).toLocaleDateString()}
                </span>
              </div>
            ))}
          </div>
        )}

        {(offset > 0 || hasMore) && (
          <div className="flex items-center justify-between px-5 py-3 border-t border-surface-3 bg-surface-2/30 font-mono text-xs">
            <button
              type="button"
              disabled={offset === 0}
              onClick={() => setOffset((o) => Math.max(0, o - PAGE_SIZE))}
              className="px-3 py-1 rounded border border-surface-3 text-muted hover:text-correct disabled:opacity-40"
            >
              ← Prev
            </button>
            <button
              type="button"
              disabled={!hasMore}
              onClick={() => setOffset((o) => o + PAGE_SIZE)}
              className="px-3 py-1 rounded border border-surface-3 text-muted hover:text-correct disabled:opacity-40"
            >
              Next →
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
