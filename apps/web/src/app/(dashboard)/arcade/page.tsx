'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Terminal,
  Music,
  ChevronRight,
  Trophy,
  Gamepad2,
  Zap,
  Sparkles,
  Crown,
} from 'lucide-react';
import {
  arcadeApi,
  type ArcadeGameBest,
  type ArcadeGameId,
  type ArcadeLeaderboardItem,
} from '@/lib/api';
import { loadLocalArcadeBests } from '@/lib/arcadeCorpus';
import { useUserStore, selectTokens, selectUser } from '@/store/userStore';

export default function ArcadeHubPage() {
  const token = useUserStore(selectTokens)?.accessToken;
  const user  = useUserStore(selectUser);

  const [bests, setBests]               = useState<Record<string, ArcadeGameBest>>({});
  const [boardGame, setBoardGame]       = useState<ArcadeGameId>('terminal-breach');
  const [boardDiff, setBoardDiff]       = useState<string>('all');
  const [entries, setEntries]           = useState<ArcadeLeaderboardItem[]>([]);
  const [loadingBoard, setLoadingBoard] = useState(true);

  // Load personal bests (merge user-scoped local fallback + server summary)
  useEffect(() => {
    const local = loadLocalArcadeBests(user?.id);
    const merged: Record<string, ArcadeGameBest> = {};
    for (const [k, v] of Object.entries(local)) {
      merged[k] = {
        bestScore:    v.bestScore,
        highestStage: v.highestStage,
        bestWpm:      v.bestWpm,
        bestCombo:    v.bestCombo,
        runsPlayed:   v.runsPlayed,
        clears:       v.clears,
      };
    }
    setBests(merged);

    if (!token) return;
    let active = true;
    arcadeApi
      .mySummary(token)
      .then((res) => {
        if (!active) return;
        setBests((prev) => {
          const next = { ...prev };
          for (const [gid, s] of Object.entries(res.bestByGame)) {
            const p = prev[gid];
            next[gid] = {
              bestScore:    Math.max(p?.bestScore ?? 0, s.bestScore),
              highestStage: Math.max(p?.highestStage ?? 0, s.highestStage),
              bestWpm:      Math.max(p?.bestWpm ?? 0, s.bestWpm),
              bestCombo:    Math.max(p?.bestCombo ?? 0, s.bestCombo),
              runsPlayed:   Math.max(p?.runsPlayed ?? 0, s.runsPlayed),
              clears:       Math.max(p?.clears ?? 0, s.clears),
            };
          }
          return next;
        });
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [token, user?.id]);

  // Load Arcade Leaderboard
  useEffect(() => {
    let active = true;
    setLoadingBoard(true);
    arcadeApi
      .leaderboard(boardGame, boardDiff, token ?? undefined)
      .then((res) => {
        if (active) setEntries(res.entries);
      })
      .catch(() => {
        if (active) setEntries([]);
      })
      .finally(() => {
        if (active) setLoadingBoard(false);
      });
    return () => {
      active = false;
    };
  }, [boardGame, boardDiff, token]);

  const breachBest  = bests['terminal-breach'];
  const cadenceBest = bests['cadence'];

  const diffOptions =
    boardGame === 'terminal-breach'
      ? [
          { id: 'all',    label: 'All' },
          { id: 'easy',   label: 'Easy' },
          { id: 'normal', label: 'Normal' },
          { id: 'hard',   label: 'Hard' },
          { id: 'insane', label: 'Insane' },
        ]
      : [
          { id: 'all',       label: 'All' },
          { id: 'chill',     label: 'Chill' },
          { id: 'groove',    label: 'Groove' },
          { id: 'flow',      label: 'Flowstate' },
          { id: 'metronome', label: 'Metronome' },
        ];

  return (
    <div className="max-w-5xl mx-auto px-4 py-8 space-y-8 font-mono">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 text-xs text-violet-light font-semibold uppercase tracking-widest">
            <Gamepad2 size={15} /> KEYSTRA ARCADE
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold text-correct tracking-tight mt-1">
            Skill Games Built for Real Speed
          </h1>
          <p className="text-xs text-muted mt-1 max-w-2xl">
            Zero-latency, modern typing games powered by Web Audio synthesis and 60fps Canvas — every completed run awards real Keystra XP and posts to the Arcade Leaderboard.
          </p>
        </div>
      </div>

      {/* Featured Game Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {/* Card 1: Terminal Breach */}
        <div className="group relative rounded-2xl border border-emerald-500/35 bg-surface-1 p-6 flex flex-col justify-between gap-5 hover:border-emerald-500/70 transition-all overflow-hidden shadow-card">
          <div className="absolute -top-16 -right-16 w-48 h-48 rounded-full bg-emerald-500/10 blur-3xl pointer-events-none" />
          <div className="space-y-3 relative">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-700 dark:text-emerald-400 text-xs font-bold">
                <Terminal size={14} /> CYBER HEIST
              </span>
              <span className="text-[11px] text-muted">5 Stages · 8 Languages</span>
            </div>

            <h2 className="text-xl font-bold text-correct">Terminal Breach</h2>
            <p className="text-xs text-muted leading-relaxed">
              Mix multiple programming languages at once (TS, JS, Python, SQL, Bash, Rust, Go, C++) and crack 5 escalating security nodes before the live Trace meter hits 100%. Chain streaks for 2x Overclock and counter ICE spikes on the fly.
            </p>

            <div className="flex flex-wrap gap-1.5 pt-1">
              {['Multi-Language Stack', '4 Difficulties', 'Overclock 2x', 'Boss Vault'].map((tag) => (
                <span
                  key={tag}
                  className="text-[10px] px-2 py-0.5 rounded-md bg-surface border border-surface-3 text-muted"
                >
                  {tag}
                </span>
              ))}
            </div>
          </div>

          <div className="space-y-4 relative">
            <div className="grid grid-cols-3 gap-2 pt-3 border-t border-surface-3/70 text-xs">
              <div>
                <div className="text-[10px] text-untyped">BEST SCORE</div>
                <div className="font-bold text-emerald-600 dark:text-emerald-400">
                  {breachBest ? breachBest.bestScore.toLocaleString() : '—'}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-untyped">MAX STAGE</div>
                <div className="font-bold text-correct">
                  {breachBest ? `${breachBest.highestStage} / 5` : '—'}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-untyped">CLEARS</div>
                <div className="font-bold text-correct">
                  {breachBest ? breachBest.clears : 0}
                </div>
              </div>
            </div>

            <Link
              href="/arcade/terminal-breach"
              className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-xs font-bold
                         bg-emerald-600 dark:bg-emerald-500 text-white dark:text-slate-950
                         hover:bg-emerald-500 dark:hover:bg-emerald-400 transition-all"
            >
              <Zap size={14} /> Launch Terminal Breach <ChevronRight size={14} />
            </Link>
          </div>
        </div>

        {/* Card 2: Cadence */}
        <div className="group relative rounded-2xl border border-violet/35 bg-surface-1 p-6 flex flex-col justify-between gap-5 hover:border-violet-light/60 transition-all overflow-hidden shadow-card">
          <div className="absolute -top-16 -right-16 w-48 h-48 rounded-full bg-violet/15 blur-3xl pointer-events-none" />
          <div className="space-y-3 relative">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-violet/20 border border-violet/35 text-violet-light text-xs font-bold">
                <Music size={14} /> RHYTHM HIGHWAY
              </span>
              <span className="text-[11px] text-muted">4 Synth Tracks · 3 Acts</span>
            </div>

            <h2 className="text-xl font-bold text-correct">Cadence</h2>
            <p className="text-xs text-muted leading-relaxed">
              Lock your keystrokes to a live procedural Web Audio synth beat on a 60fps Canvas highway. Hit PERFECT timing windows to climb combos and dynamically layer drums, arpeggios, and harmonic synths in real time.
            </p>

            <div className="flex flex-wrap gap-1.5 pt-1">
              {['86–132 BPM', '4-Layer Adaptive Audio', '60fps Visualizer', 'Beat Offset ±ms'].map((tag) => (
                <span
                  key={tag}
                  className="text-[10px] px-2 py-0.5 rounded-md bg-surface border border-surface-3 text-muted"
                >
                  {tag}
                </span>
              ))}
            </div>
          </div>

          <div className="space-y-4 relative">
            <div className="grid grid-cols-3 gap-2 pt-3 border-t border-surface-3/70 text-xs">
              <div>
                <div className="text-[10px] text-untyped">BEST SCORE</div>
                <div className="font-bold text-violet-light">
                  {cadenceBest ? cadenceBest.bestScore.toLocaleString() : '—'}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-untyped">MAX COMBO</div>
                <div className="font-bold text-amber-600 dark:text-amber-400">
                  {cadenceBest ? `${cadenceBest.bestCombo}x` : '—'}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-untyped">BEST WPM</div>
                <div className="font-bold text-correct">
                  {cadenceBest ? cadenceBest.bestWpm : '—'}
                </div>
              </div>
            </div>

            <Link
              href="/arcade/cadence"
              className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-xs font-bold
                         bg-violet text-white hover:bg-violet-light transition-all"
            >
              <Sparkles size={14} /> Launch Cadence <ChevronRight size={14} />
            </Link>
          </div>
        </div>
      </div>

      {/* Arcade Leaderboard */}
      <section className="rounded-2xl border border-surface-3 bg-surface-1 p-5 space-y-4 shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Crown size={16} className="text-amber-500" />
            <h2 className="text-sm font-bold text-correct">Arcade High Scores</h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex bg-surface border border-surface-3 rounded-lg p-0.5 text-xs">
              <button
                onClick={() => {
                  setBoardGame('terminal-breach');
                  setBoardDiff('all');
                }}
                className={`px-3 py-1 rounded-md transition-colors ${
                  boardGame === 'terminal-breach'
                    ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-400 font-semibold'
                    : 'text-muted hover:text-correct'
                }`}
              >
                Terminal Breach
              </button>
              <button
                onClick={() => {
                  setBoardGame('cadence');
                  setBoardDiff('all');
                }}
                className={`px-3 py-1 rounded-md transition-colors ${
                  boardGame === 'cadence'
                    ? 'bg-violet/25 text-violet-light font-semibold'
                    : 'text-muted hover:text-correct'
                }`}
              >
                Cadence
              </button>
            </div>

            <div className="flex flex-wrap gap-1">
              {diffOptions.map((opt) => (
                <button
                  key={opt.id}
                  onClick={() => setBoardDiff(opt.id)}
                  className={`px-2 py-1 rounded-md text-[11px] border transition-colors ${
                    boardDiff === opt.id
                      ? 'bg-surface-3 border-violet/40 text-correct font-semibold'
                      : 'bg-surface border-surface-3 text-untyped hover:text-muted'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {loadingBoard ? (
          <div className="py-10 text-center text-xs text-muted">Loading arcade leaderboard…</div>
        ) : entries.length === 0 ? (
          <div className="py-10 text-center space-y-2">
            <Trophy size={22} className="mx-auto text-untyped/60" />
            <p className="text-xs text-muted">
              No scores posted yet for this filter. Complete a run to claim #1!
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-[10px] uppercase text-untyped border-b border-surface-3">
                  <th className="py-2 pr-3">#</th>
                  <th className="py-2 pr-3">Player</th>
                  <th className="py-2 pr-3">Score</th>
                  <th className="py-2 pr-3">Rank</th>
                  <th className="py-2 pr-3">Difficulty</th>
                  <th className="py-2 pr-3">WPM</th>
                  <th className="py-2 pr-3">Acc</th>
                  <th className="py-2 text-right">Combo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-3/50">
                {entries.map((row) => (
                  <tr
                    key={`${row.userId}-${row.position}`}
                    className={row.isCurrentUser ? 'bg-violet/10' : ''}
                  >
                    <td className="py-2.5 pr-3 font-bold text-muted">#{row.position}</td>
                    <td className="py-2.5 pr-3 font-semibold text-correct">
                      {row.username}
                      {row.isCurrentUser && (
                        <span className="ml-1.5 text-[10px] text-violet-light">(you)</span>
                      )}
                    </td>
                    <td className="py-2.5 pr-3 font-bold text-emerald-600 dark:text-emerald-400">
                      {row.score.toLocaleString()}
                    </td>
                    <td className="py-2.5 pr-3 font-bold text-amber-600 dark:text-amber-400">{row.rank}</td>
                    <td className="py-2.5 pr-3 capitalize text-muted">{row.difficulty}</td>
                    <td className="py-2.5 pr-3 text-correct">{row.wpm}</td>
                    <td className="py-2.5 pr-3 text-muted">{row.accuracy}%</td>
                    <td className="py-2.5 text-right text-violet-light">{row.maxCombo}x</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
