'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Trophy, Lock, CheckCircle2, Sparkles } from 'lucide-react';
import { useUserStore, selectTokens, selectUser } from '@/store/userStore';
import { analyticsApi, type AchievementItem } from '@/lib/api';

export default function AchievementsPage() {
  const tokens = useUserStore(selectTokens);
  const user   = useUserStore(selectUser);

  const [items,     setItems]     = useState<AchievementItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error,     setError]     = useState('');

  useEffect(() => {
    if (!tokens?.accessToken) {
      setIsLoading(false);
      return;
    }
    let cancelled = false;
    setIsLoading(true);
    analyticsApi.achievements(tokens.accessToken)
      .then((data) => {
        if (!cancelled) setItems(data);
      })
      .catch((err: Error) => {
        if (!cancelled) setError(err.message);
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => { cancelled = true; };
  }, [tokens?.accessToken]);

  const unlockedCount = items.filter((a) => a.unlocked).length;
  const totalXpEarned = items.filter((a) => a.unlocked).reduce((s, a) => s + a.xpReward, 0);

  if (!user) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-16 text-center flex flex-col items-center gap-4">
        <Trophy size={32} className="text-violet-light" />
        <h1 className="text-2xl font-mono font-semibold text-correct">Achievements</h1>
        <p className="text-sm font-mono text-muted">Sign in to track milestones and earn bonus XP.</p>
        <Link href="/login" className="classic-btn px-5 py-2.5 rounded-xl font-mono text-sm">
          Sign in →
        </Link>
      </div>
    );
  }

  return (
    <div className="w-full max-w-4xl mx-auto px-4 py-10 flex flex-col gap-6 animate-fade-in">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <Trophy size={20} className="text-amber-500" />
            <h1 className="text-2xl font-semibold font-mono text-correct">Achievements</h1>
          </div>
          <p className="text-xs font-mono text-muted mt-1">
            {unlockedCount}/{items.length} unlocked · {totalXpEarned.toLocaleString()} bonus XP earned
          </p>
        </div>

        <Link
          href="/practice"
          className="px-4 py-2 rounded-xl bg-violet/15 border border-violet/30 text-violet-light font-mono text-xs hover:bg-violet/25 transition-colors"
        >
          Go to Arena →
        </Link>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-incorrect/10 border border-incorrect/30 text-incorrect font-mono text-sm">
          {error}
        </div>
      )}

      {isLoading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-28 rounded-2xl bg-surface-2 border border-surface-3 animate-pulse" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {items.map((item) => (
            <div
              key={item.id}
              className={`rounded-2xl border p-5 flex items-start gap-4 transition-all ${
                item.unlocked
                  ? 'bg-surface-1 border-amber-500/40 shadow-card'
                  : 'bg-surface-1/50 border-surface-3 opacity-70'
              }`}
            >
              <div
                className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${
                  item.unlocked
                    ? 'bg-amber-500/15 text-amber-500 border border-amber-500/30'
                    : 'bg-surface-2 text-untyped border border-surface-3'
                }`}
              >
                {item.unlocked ? <CheckCircle2 size={20} /> : <Lock size={18} />}
              </div>

              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-mono text-sm font-semibold text-correct truncate">
                    {item.name}
                  </h2>
                  <span className="flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono bg-violet/15 text-violet-light shrink-0">
                    <Sparkles size={10} />+{item.xpReward} XP
                  </span>
                </div>
                <p className="text-xs font-mono text-muted mt-1">{item.description}</p>
                <p className="text-[10px] font-mono text-untyped mt-2">
                  {item.unlocked && item.unlockedAt
                    ? `Unlocked ${new Date(item.unlockedAt).toLocaleDateString()}`
                    : 'Locked'}
                </p>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
