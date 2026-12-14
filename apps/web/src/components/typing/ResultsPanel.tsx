'use client';
/**
 * ResultsPanel — shown when status === 'finished'.
 *
 * MODES:
 *   Practice mode (no isAcademy param): Restart + View Stats
 *   Academy mode  (isAcademy=1 in URL):  4 distinct buttons:
 *     1. Restart       — re-run the exact same chapter drill
 *     2. Next Chapter  — auto-launch next chapter (hidden if final)
 *     3. Back to Academy — /learn
 *     4. Stats         — /dashboard
 *
 * URL params consumed:
 *   isAcademy   — '1' when launched from Academy
 *   nextRoute   — URL to route to on Next Chapter click (e.g. /learn?autoLaunch=1.2)
 *   reqWpm      — minimum WPM to pass a test chapter (0 = no gate)
 *   reqAcc      — minimum accuracy to pass a test chapter (0 = no gate)
 */

import React from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { motion, AnimatePresence }    from 'framer-motion';
import { RotateCcw, ChevronRight, GraduationCap, BarChart2, CheckCircle2, XCircle, Trophy, Target } from 'lucide-react';
import { useTypingStore, selectResults, selectSubmitState } from '@/store/typingStore';
import { useUserStore, selectIsAuthed } from '@/store/userStore';
import { SessionResultsChart } from './SessionResultsChart';

function sanitizeInternalRoute(route: string | null): string | null {
  if (!route) return null;
  // Prevent Open Redirects: only allow relative in-app paths starting with single '/'
  if (!route.startsWith('/') || route.startsWith('//')) return null;
  return route;
}


const StatBlock = ({ label, value, sub }: {
  label: string; value: string | number; sub?: string;
}) => (
  <div className="flex flex-col items-center gap-0.5">
    <span className="stat-value">{value}</span>
    {sub && <span className="text-[10px] text-violet-light font-mono">{sub}</span>}
    <span className="stat-label">{label}</span>
  </div>
);


function XpBadge({
  xp,
  status,
  isAuthed,
}: {
  xp: number;
  status: 'idle' | 'submitting' | 'success' | 'error' | 'flagged';
  isAuthed: boolean;
}) {
  if (!isAuthed) return null;
  if (status === 'flagged') {
    return (
      <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-incorrect/10 border border-incorrect/30 text-incorrect text-xs font-mono font-semibold">
        Session flagged · 0 XP
      </div>
    );
  }
  if (status === 'submitting') {
    return (
      <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-violet/10 border border-violet/20 text-muted text-xs font-mono">
        saving…
      </div>
    );
  }
  if (status === 'error') {
    return (
      <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-incorrect/10 border border-incorrect/30 text-incorrect text-xs font-mono font-semibold">
        Save failed · check connection
      </div>
    );
  }
  if (xp <= 0) return null;
  return (
    <motion.div
      initial={{ scale: 0.6, opacity: 0 }}
      animate={{ scale: 1,   opacity: 1 }}
      transition={{ delay: 0.25, type: 'spring', stiffness: 220, damping: 18 }}
      className="flex items-center gap-1.5 px-3 py-1 rounded-full
                 bg-violet/15 border border-violet/30
                 text-violet-light text-xs font-mono font-semibold"
    >
      +{xp} XP
    </motion.div>
  );
}


function PassFailBanner({ passed, reqWpm, reqAcc }: {
  passed: boolean; reqWpm: number; reqAcc: number;
}) {
  if (reqWpm === 0 && reqAcc === 0) return null;
  return (
    <motion.div
      initial={{ opacity: 0, y: -8 }}
      animate={{ opacity: 1,  y: 0  }}
      className={[
        'flex items-center gap-2 px-4 py-2 rounded-xl border text-sm font-mono font-semibold',
        passed
          ? 'bg-correct/10 border-correct/30 text-correct'
          : 'bg-incorrect/10 border-incorrect/30 text-incorrect',
      ].join(' ')}
    >
      {passed
        ? <><CheckCircle2 size={15} strokeWidth={2} /> Chapter Passed!</>
        : <><XCircle     size={15} strokeWidth={2} /> Need {reqWpm}+ WPM &amp; {reqAcc}%+ accuracy</>}
    </motion.div>
  );
}


const ResultsPanel = React.memo(function ResultsPanel({
  onRestart,
  onPracticeMissed,
}: {
  onRestart: () => void;
  onPracticeMissed?: (words: string[]) => void;
}) {
  const results      = useTypingStore(selectResults);
  const submitState  = useTypingStore(selectSubmitState);
  const isAuthed     = useUserStore(selectIsAuthed);
  const router       = useRouter();
  const searchParams = useSearchParams();

  if (!results) return null;

  const { wpm, rawWpm, accuracy, correctWords, totalWords, durationMs } = results;
  const seconds = Math.round(durationMs / 1000);

  const isAcademy = searchParams.get('isAcademy') === '1';
  const nextRoute = sanitizeInternalRoute(searchParams.get('nextRoute'));
  const reqWpm    = parseInt(searchParams.get('reqWpm') ?? '0', 10) || 0;
  const reqAcc    = parseInt(searchParams.get('reqAcc') ?? '0', 10) || 0;
  const hasGate   = reqWpm > 0 || reqAcc > 0;
  const passed    = Math.round(wpm) >= reqWpm && Math.round(accuracy) >= reqAcc;
  const canAdvance = Boolean(nextRoute && (!hasGate || passed));

  const topErrors = Object.entries(results.weakKeyMap)
    .sort(([, a], [, b]) => b.errors / b.total - a.errors / a.total)
    .slice(0, 6);

  return (
    <div
      id="results-panel"
      className="results-enter absolute inset-0 flex flex-col items-center justify-center
                 gap-6 bg-surface/[0.97] backdrop-blur-md rounded-2xl z-20 p-8 overflow-y-auto"
      role="dialog"
      aria-label="Session results"
    >
      <div className="flex flex-col items-center gap-2">
        <h2 className="text-2xl font-semibold text-correct">Session Complete</h2>
        <p className="text-muted text-sm font-mono">
          {seconds}s · {correctWords}/{totalWords} words correct
        </p>
        <XpBadge xp={submitState.xpGained} status={submitState.status} isAuthed={isAuthed} />
      </div>

      <AnimatePresence>
        {hasGate && (
          <PassFailBanner passed={passed} reqWpm={reqWpm} reqAcc={reqAcc} />
        )}
      </AnimatePresence>

      {/* Achievement Unlock Toast Banner */}
      {submitState.unlockedAchievements && submitState.unlockedAchievements.length > 0 && (
        <motion.div
          initial={{ opacity: 0, y: -8, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          className="flex flex-wrap items-center justify-center gap-2 px-4 py-2 rounded-xl
                     bg-amber-500/15 border border-amber-500/35 text-amber-600 dark:text-amber-300
                     text-xs font-mono font-semibold"
        >
          <Trophy size={14} strokeWidth={2.2} />
          <span>Unlocked:</span>
          {submitState.unlockedAchievements.map((a) => (
            <span key={a.slug} className="px-2 py-0.5 rounded-md bg-amber-500/20">
              {a.slug.replace(/_/g, ' ')} (+{a.xpReward} XP)
            </span>
          ))}
        </motion.div>
      )}

      <div className="flex items-center justify-center gap-12">
        <StatBlock label="WPM"    value={wpm}             />
        <div className="w-px h-12 bg-surface-3" />
        <StatBlock label="RAW"    value={rawWpm}          />
        <div className="w-px h-12 bg-surface-3" />
        <StatBlock label="ACC"    value={`${accuracy}%`} />
      </div>

      {/* Per-second WPM & Error Timeline Chart */}
      <SessionResultsChart events={results.keystrokeEvents} />

      {/* Practice Missed Words 1-click button */}
      {!isAcademy && onPracticeMissed && results.missedWords && results.missedWords.length > 0 && (
        <button
          type="button"
          onClick={() => onPracticeMissed(results.missedWords!)}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-incorrect/30
                     bg-incorrect/10 hover:bg-incorrect/20 text-incorrect text-xs font-mono font-medium
                     transition-colors"
        >
          <Target size={13} />
          Practice {results.missedWords.length} Missed {results.missedWords.length === 1 ? 'Word' : 'Words'}
        </button>
      )}

      {topErrors.length > 0 && (
        <div className="flex flex-col items-center gap-2 w-full max-w-sm">
          <p className="stat-label">Weak Keys</p>
          <div className="flex flex-wrap justify-center gap-2">
            {topErrors.map(([key, stat]) => (
              <div
                key={key}
                className="flex flex-col items-center bg-surface-2 border border-surface-3
                           rounded-lg px-3 py-2 min-w-[48px]"
              >
                <span className="font-mono text-lg text-incorrect font-bold">
                  {key === ' ' ? '⎵' : key}
                </span>
                <span className="text-[10px] text-muted">
                  {Math.round((stat.errors / stat.total) * 100)}% err
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {isAcademy ? (
        <div className="flex flex-col items-center gap-3 w-full max-w-xs">
          {/* Row 1: Primary actions */}
          <div className="flex items-center gap-3 w-full">
            {/* 1. Restart */}
            <button
              id="restart-btn"
              onClick={onRestart}
              className="flex-1 flex items-center justify-center gap-2
                         bg-surface-2 hover:bg-surface-3 border border-surface-3
                         text-muted hover:text-correct font-mono text-sm font-medium
                         px-4 py-2.5 rounded-xl transition-all duration-150 active:scale-95"
            >
              <RotateCcw size={13} strokeWidth={2.5} />
              Restart
            </button>

            {/* 2. Next Chapter (hidden if final chapter or failed a test gate) */}
            {canAdvance && (
              <button
                id="next-chapter-btn"
                disabled={submitState.status === 'submitting'}
                onClick={() => router.push(nextRoute!)}
                className="flex-1 flex items-center justify-center gap-2
                           bg-violet hover:bg-violet-light disabled:opacity-60 disabled:cursor-wait
                           text-white font-mono text-sm font-semibold
                           px-4 py-2.5 rounded-xl
                           transition-all duration-150 active:scale-95
                           shadow-purple-glow"
                autoFocus
              >
                {submitState.status === 'submitting' ? 'Saving…' : 'Next Chapter'}
                <ChevronRight size={14} strokeWidth={2.5} />
              </button>
            )}
          </div>

          {/* Row 2: Secondary navigation */}
          <div className="flex items-center gap-3 w-full">
            {/* 3. Back to Academy */}
            <button
              id="back-to-academy-btn"
              onClick={() => router.push('/learn')}
              className="flex-1 flex items-center justify-center gap-2
                         border border-violet/30 bg-violet/8 hover:bg-violet/15
                         text-violet-light font-mono text-sm font-medium
                         px-4 py-2.5 rounded-xl transition-all duration-150 active:scale-95"
            >
              <GraduationCap size={13} strokeWidth={2} />
              Academy
            </button>

            {/* 4. Stats / Dashboard */}
            <button
              id="view-stats-btn"
              onClick={() => router.push('/dashboard')}
              className="flex-1 flex items-center justify-center gap-2
                         border border-surface-3/60 hover:border-surface-3
                         text-muted hover:text-correct font-mono text-sm font-medium
                         px-4 py-2.5 rounded-xl transition-all duration-150 active:scale-95"
            >
              <BarChart2 size={13} strokeWidth={2} />
              Stats
            </button>
          </div>

          {/* Tab hint */}
          <p className="text-[10px] font-mono text-untyped/60 mt-1">
            press <kbd className="bg-surface-2 border border-surface-3 px-1 py-0.5 rounded">tab</kbd> to restart
          </p>
        </div>
      ) : (
        <div className="flex items-center gap-4">
          <button
            id="restart-btn"
            onClick={onRestart}
            className="flex items-center gap-2 bg-violet hover:bg-violet/80
                       text-white font-medium px-6 py-3 rounded-xl
                       transition-all duration-150 active:scale-95
                       focus-visible:ring-2 focus-visible:ring-violet-light
                       focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
            autoFocus
          >
            <span>Restart</span>
            <kbd className="text-xs bg-white/10 px-1.5 py-0.5 rounded font-mono">Tab</kbd>
          </button>

          {canAdvance ? (
            <button
              id="next-chapter-btn"
              onClick={() => router.push(nextRoute!)}
              className="flex items-center gap-2 bg-violet hover:bg-violet-light
                         text-white font-medium px-6 py-3 rounded-xl
                         transition-all duration-150 active:scale-95 shadow-md"
            >
              Next Chapter →
            </button>
          ) : (
            <button
              id="view-dashboard-btn"
              onClick={() => router.push('/dashboard')}
              className="text-muted hover:text-correct transition-colors text-sm underline
                         underline-offset-2"
            >
              View stats →
            </button>
          )}
        </div>
      )}
    </div>
  );
});

ResultsPanel.displayName = 'ResultsPanel';
export default ResultsPanel;
