'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ShieldAlert,
  Terminal,
  Zap,
  Volume2,
  VolumeX,
  RotateCcw,
  ChevronRight,
  CheckCircle2,
  Lock,
  Cpu,
  Trophy,
  ArrowLeft,
} from 'lucide-react';
import {
  BREACH_DIFFICULTIES,
  BREACH_STAGES,
  CODE_LANGUAGES,
  LANGUAGE_PRESETS,
  pickBreachPrompts,
  saveLocalArcadeBest,
  type BreachDifficultyId,
  type BreachPrompt,
  type CodeLangId,
} from '@/lib/arcadeCorpus';
import {
  playIceAlert,
  playNodeBreached,
  playOverclockActivated,
  playTerminalError,
  playTerminalKey,
  playTraceDetected,
  playVaultUnlocked,
} from '@/lib/arcadeAudio';
import { arcadeApi } from '@/lib/api';
import { useUserStore, selectTokens, selectUser } from '@/store/userStore';
import { useAnalyticsStore } from '@/store/analyticsStore';

type Phase = 'setup' | 'playing' | 'stage-clear' | 'debrief';

interface StageSplit {
  stage:    number;
  name:     string;
  wpm:      number;
  accuracy: number;
  timeSec:  number;
}

interface LogEntry {
  id:     number;
  lang:   string;
  text:   string;
  isIce?: boolean;
}

function computeBreachRank(
  completed: boolean,
  stageReached: number,
  accuracy: number,
  traceLeft: number,
): 'S+' | 'S' | 'A' | 'B' | 'C' {
  if (completed && accuracy >= 96 && traceLeft >= 35) return 'S+';
  if (completed && accuracy >= 92) return 'S';
  if (completed || (stageReached >= 4 && accuracy >= 88)) return 'A';
  if (stageReached >= 3) return 'B';
  return 'C';
}

export function TerminalBreachGame() {
  const token = useUserStore(selectTokens)?.accessToken;
  const user  = useUserStore(selectUser);

  // Loadout state
  const [selectedLangs, setSelectedLangs] = useState<CodeLangId[]>(['typescript', 'python', 'bash']);
  const [difficulty, setDifficulty]       = useState<BreachDifficultyId>('normal');
  const [muted, setMuted]                 = useState(false);

  // Run state
  const [phase, setPhase]                 = useState<Phase>('setup');
  const [stageIdx, setStageIdx]           = useState(0);
  const [prompts, setPrompts]             = useState<BreachPrompt[]>([]);
  const [promptIdx, setPromptIdx]         = useState(0);
  const [charIdx, setCharIdx]             = useState(0);
  const [trace, setTrace]                 = useState(0);
  const [score, setScore]                 = useState(0);
  const [streak, setStreak]               = useState(0);
  const [maxCombo, setMaxCombo]           = useState(0);
  const [overclock, setOverclock]         = useState(false);
  const [errorFlash, setErrorFlash]       = useState(false);
  const [log, setLog]                     = useState<LogEntry[]>([]);
  const [splits, setSplits]               = useState<StageSplit[]>([]);
  const [completed, setCompleted]         = useState(false);

  // Counters
  const [totalHits, setTotalHits]         = useState(0);
  const [totalMisses, setTotalMisses]     = useState(0);
  const [liveWpm, setLiveWpm]             = useState(0);
  const [xpAwarded, setXpAwarded]         = useState<number | null>(null);
  const [submitting, setSubmitting]       = useState(false);

  // Mutable refs for 60fps tick, stable listeners & timeout cleanup
  const runStartMsRef       = useRef<number>(0);
  const pausedMsRef         = useRef<number>(0);
  const pauseStartedMsRef   = useRef<number | null>(null);
  const stageStartMsRef     = useRef<number>(0);
  const stageHitsRef        = useRef<number>(0);
  const stageMissesRef      = useRef<number>(0);
  const totalHitsRef        = useRef<number>(0);
  const totalMissesRef      = useRef<number>(0);
  const traceRef            = useRef<number>(0);
  const scoreRef            = useRef<number>(0);
  const streakRef           = useRef<number>(0);
  const maxComboRef         = useRef<number>(0);
  const overclockRef        = useRef<boolean>(false);
  const logCounterRef       = useRef<number>(1);
  const submittedRef        = useRef<boolean>(false);
  const stageIdxRef         = useRef<number>(0);
  const promptsRef          = useRef<BreachPrompt[]>([]);
  const promptIdxRef        = useRef<number>(0);
  const charIdxRef          = useRef<number>(0);
  const splitsRef           = useRef<StageSplit[]>([]);
  const mutedRef            = useRef<boolean>(false);
  const stageTimerRef       = useRef<number | null>(null);
  const flashTimerRef       = useRef<number | null>(null);
  const mobileInputRef      = useRef<HTMLInputElement | null>(null);

  mutedRef.current = muted;

  const diffCfg      = BREACH_DIFFICULTIES[difficulty];
  const currentStage = BREACH_STAGES[stageIdx] ?? BREACH_STAGES[0];
  const activePrompt = prompts[promptIdx];

  const langMap = useMemo(() => {
    const m: Record<string, { label: string; short: string; color: string }> = {};
    for (const l of CODE_LANGUAGES) m[l.id] = l;
    return m;
  }, []);

  const clearTimers = useCallback(() => {
    if (stageTimerRef.current !== null) {
      window.clearTimeout(stageTimerRef.current);
      stageTimerRef.current = null;
    }
    if (flashTimerRef.current !== null) {
      window.clearTimeout(flashTimerRef.current);
      flashTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => clearTimers();
  }, [clearTimers]);

  const abortToSetup = useCallback(() => {
    clearTimers();
    pauseStartedMsRef.current = null;
    setPhase('setup');
  }, [clearTimers]);

  const toggleLanguage = (id: CodeLangId) => {
    setSelectedLangs((prev) => {
      if (prev.includes(id)) {
        if (prev.length === 1) return prev;
        return prev.filter((x) => x !== id);
      }
      return [...prev, id];
    });
  };

  const getActiveElapsedMs = (now: number) => {
    const currentPause = pauseStartedMsRef.current ? now - pauseStartedMsRef.current : 0;
    return Math.max(500, now - runStartMsRef.current - pausedMsRef.current - currentPause);
  };

  const finishRun = useCallback(
    async (didComplete: boolean, finalStageNumber: number, finalSplits: StageSplit[]) => {
      if (submittedRef.current) return;
      submittedRef.current = true;
      clearTimers();

      setCompleted(didComplete);
      setPhase('debrief');

      if (didComplete) {
        playVaultUnlocked(mutedRef.current);
      } else {
        playTraceDetected(mutedRef.current);
      }

      const elapsedMin = Math.max(0.05, getActiveElapsedMs(performance.now()) / 60_000);
      const finalWpm   = Math.min(260, Math.round((totalHitsRef.current / 5) / elapsedMin));
      const totalTyped = totalHitsRef.current + totalMissesRef.current;
      const finalAcc   = totalTyped > 0 ? Math.round((totalHitsRef.current / totalTyped) * 1000) / 10 : 100;
      const traceLeft  = Math.max(0, Math.round(100 - traceRef.current));
      const finalScore = Math.round(
        scoreRef.current + (didComplete ? Math.round(traceLeft * 45 * diffCfg.scoreMultiplier) : 0),
      );

      setScore(finalScore);
      setLiveWpm(finalWpm);
      setSplits(finalSplits);

      const rank = computeBreachRank(didComplete, finalStageNumber, finalAcc, traceLeft);

      saveLocalArcadeBest(
        'terminal-breach',
        {
          score:        finalScore,
          rank,
          stageReached: finalStageNumber,
          completed:    didComplete,
          wpm:          finalWpm,
          maxCombo:     maxComboRef.current,
        },
        user?.id,
      );

      if (token) {
        setSubmitting(true);
        try {
          const res = await arcadeApi.submitRun(
            {
              gameId:       'terminal-breach',
              difficulty,
              score:        finalScore,
              rank,
              stageReached: finalStageNumber,
              completed:    didComplete,
              wpm:          finalWpm,
              accuracy:     finalAcc,
              maxCombo:     maxComboRef.current,
              metadata:     {
                languages: selectedLangs,
                traceRemaining: traceLeft,
              },
            },
            token,
          );
          setXpAwarded(res.xpEarned);
          if (res.newXp !== undefined || res.newRank !== undefined) {
            useUserStore.getState().updateUserProgress({ xp: res.newXp, rank: res.newRank });
          }
          useAnalyticsStore.getState().invalidate();
        } catch {
          setXpAwarded(null);
        } finally {
          setSubmitting(false);
        }
      }
    },
    [clearTimers, diffCfg.scoreMultiplier, difficulty, selectedLangs, token, user?.id],
  );

  const loadStage = useCallback(
    (idx: number) => {
      if (pauseStartedMsRef.current !== null) {
        pausedMsRef.current += performance.now() - pauseStartedMsRef.current;
        pauseStartedMsRef.current = null;
      }

      const stageSpec = BREACH_STAGES[idx];
      const count = stageSpec.isBoss ? 3 : diffCfg.promptsPerStage;
      const nextPrompts = pickBreachPrompts(selectedLangs, stageSpec.stage, count, diffCfg.iceChance);

      stageIdxRef.current  = idx;
      promptsRef.current   = nextPrompts;
      promptIdxRef.current = 0;
      charIdxRef.current   = 0;

      setStageIdx(idx);
      setPrompts(nextPrompts);
      setPromptIdx(0);
      setCharIdx(0);

      stageStartMsRef.current = performance.now();
      stageHitsRef.current = 0;
      stageMissesRef.current = 0;
      setPhase('playing');

      if (nextPrompts[0]?.isIce) {
        playIceAlert(mutedRef.current);
      }
      window.setTimeout(() => mobileInputRef.current?.focus(), 20);
    },
    [diffCfg.iceChance, diffCfg.promptsPerStage, selectedLangs],
  );

  const startOperation = useCallback(() => {
    clearTimers();
    const now = performance.now();
    runStartMsRef.current     = now;
    pausedMsRef.current       = 0;
    pauseStartedMsRef.current = null;
    stageStartMsRef.current   = now;
    stageHitsRef.current      = 0;
    stageMissesRef.current    = 0;
    totalHitsRef.current      = 0;
    totalMissesRef.current    = 0;
    traceRef.current          = 0;
    scoreRef.current          = 0;
    streakRef.current         = 0;
    maxComboRef.current       = 0;
    overclockRef.current      = false;
    submittedRef.current      = false;
    splitsRef.current         = [];

    setTrace(0);
    setScore(0);
    setStreak(0);
    setMaxCombo(0);
    setOverclock(false);
    setTotalHits(0);
    setTotalMisses(0);
    setLiveWpm(0);
    setLog([]);
    setSplits([]);
    setCompleted(false);
    setXpAwarded(null);

    loadStage(0);
  }, [clearTimers, loadStage]);

  const handleCharacterInput = useCallback(
    (ch: string) => {
      const prompt = promptsRef.current[promptIdxRef.current];
      if (!prompt) return;

      const cIdx     = charIdxRef.current;
      const expected = prompt.code[cIdx];
      if (!expected) return;

      if (ch === expected) {
        totalHitsRef.current += 1;
        stageHitsRef.current += 1;
        streakRef.current += 1;
        if (streakRef.current > maxComboRef.current) {
          maxComboRef.current = streakRef.current;
          setMaxCombo(maxComboRef.current);
        }

        if (!overclockRef.current && streakRef.current >= diffCfg.overclockStreak) {
          overclockRef.current = true;
          setOverclock(true);
          playOverclockActivated(mutedRef.current);
        } else {
          playTerminalKey(streakRef.current, overclockRef.current, mutedRef.current);
        }

        const charPoints = Math.round(
          (12 + Math.min(30, streakRef.current)) *
            (overclockRef.current ? 2 : 1) *
            (prompt.isIce ? 1.5 : 1) *
            diffCfg.scoreMultiplier,
        );
        scoreRef.current += charPoints;

        setTotalHits(totalHitsRef.current);
        setStreak(streakRef.current);
        setScore(scoreRef.current);

        const nextCharIdx = cIdx + 1;
        if (nextCharIdx >= prompt.code.length) {
          const bonus = Math.round((prompt.isIce ? 420 : 240) * diffCfg.scoreMultiplier);
          scoreRef.current += bonus;
          setScore(scoreRef.current);

          const cooldown = prompt.isIce ? diffCfg.traceClearBonus * 1.5 : diffCfg.traceClearBonus;
          traceRef.current = Math.max(0, traceRef.current - cooldown);
          setTrace(traceRef.current);

          setLog((prev) => [
            ...prev.slice(-4),
            {
              id:    logCounterRef.current++,
              lang:  prompt.isIce ? 'ICE' : (langMap[prompt.lang]?.short ?? prompt.lang),
              text:  prompt.code,
              isIce: prompt.isIce,
            },
          ]);

          const nextPromptIdx = promptIdxRef.current + 1;
          if (nextPromptIdx < promptsRef.current.length) {
            promptIdxRef.current = nextPromptIdx;
            charIdxRef.current   = 0;
            setPromptIdx(nextPromptIdx);
            setCharIdx(0);
            if (promptsRef.current[nextPromptIdx]?.isIce) {
              playIceAlert(mutedRef.current);
            } else {
              playNodeBreached(mutedRef.current);
            }
          } else {
            const stSpec   = BREACH_STAGES[stageIdxRef.current] ?? BREACH_STAGES[0];
            const stageSec = Math.max(0.5, (performance.now() - stageStartMsRef.current) / 1000);
            const stWpm    = Math.round((stageHitsRef.current / 5) / (stageSec / 60));
            const stTotal  = stageHitsRef.current + stageMissesRef.current;
            const stAcc    = stTotal > 0 ? Math.round((stageHitsRef.current / stTotal) * 100) : 100;
            const nextSplits: StageSplit[] = [
              ...splitsRef.current,
              {
                stage:    stSpec.stage,
                name:     stSpec.name,
                wpm:      stWpm,
                accuracy: stAcc,
                timeSec:  Math.round(stageSec * 10) / 10,
              },
            ];
            splitsRef.current = nextSplits;
            setSplits(nextSplits);

            const stageClearBonus = Math.round(600 * stSpec.stage * diffCfg.scoreMultiplier);
            scoreRef.current += stageClearBonus;
            setScore(scoreRef.current);

            if (stageIdxRef.current + 1 >= BREACH_STAGES.length) {
              void finishRun(true, stSpec.stage, nextSplits);
            } else {
              playNodeBreached(mutedRef.current);
              traceRef.current = Math.max(0, traceRef.current - 12);
              setTrace(traceRef.current);
              pauseStartedMsRef.current = performance.now();
              setPhase('stage-clear');
              const nextIdx = stageIdxRef.current + 1;
              stageTimerRef.current = window.setTimeout(() => {
                stageTimerRef.current = null;
                loadStage(nextIdx);
              }, 1150);
            }
          }
        } else {
          charIdxRef.current = nextCharIdx;
          setCharIdx(nextCharIdx);
        }
      } else {
        totalMissesRef.current += 1;
        stageMissesRef.current += 1;
        streakRef.current = 0;
        overclockRef.current = false;

        traceRef.current = Math.min(100, traceRef.current + diffCfg.traceErrorPenalty);

        setTotalMisses(totalMissesRef.current);
        setStreak(0);
        setOverclock(false);
        setTrace(traceRef.current);
        setErrorFlash(true);
        playTerminalError(mutedRef.current);
        if (flashTimerRef.current !== null) window.clearTimeout(flashTimerRef.current);
        flashTimerRef.current = window.setTimeout(() => {
          flashTimerRef.current = null;
          setErrorFlash(false);
        }, 160);

        if (traceRef.current >= 100) {
          const stSpec = BREACH_STAGES[stageIdxRef.current] ?? BREACH_STAGES[0];
          void finishRun(false, stSpec.stage, splitsRef.current);
        }
      }
    },
    [
      diffCfg.overclockStreak,
      diffCfg.scoreMultiplier,
      diffCfg.traceClearBonus,
      diffCfg.traceErrorPenalty,
      finishRun,
      langMap,
      loadStage,
    ],
  );

  // Real-time Trace ticker (requestAnimationFrame)
  useEffect(() => {
    if (phase !== 'playing') return;
    let rafId = 0;
    let lastTs = performance.now();

    const tick = (now: number) => {
      const dtSec = Math.min(0.1, (now - lastTs) / 1000);
      lastTs = now;

      const curPrompt = promptsRef.current[promptIdxRef.current];
      const curStage  = BREACH_STAGES[stageIdxRef.current] ?? BREACH_STAGES[0];
      const iceBoost  = curPrompt?.isIce ? 1.55 : 1.0;
      const ocScale   = overclockRef.current ? 0.5 : 1.0;
      const delta     = diffCfg.tracePerSec * curStage.traceScale * iceBoost * ocScale * dtSec;

      traceRef.current = Math.min(100, traceRef.current + delta);
      setTrace(traceRef.current);

      const elapsedMin = Math.max(0.03, getActiveElapsedMs(now) / 60_000);
      setLiveWpm(Math.min(260, Math.round((totalHitsRef.current / 5) / elapsedMin)));

      if (traceRef.current >= 100) {
        void finishRun(false, curStage.stage, splitsRef.current);
        return;
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [diffCfg.tracePerSec, finishRun, phase]);

  // Global keyboard listener (stable — never re-attaches per keystroke; Escape works during stage-clear too)
  useEffect(() => {
    if (phase !== 'playing' && phase !== 'stage-clear') return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        abortToSetup();
        return;
      }
      if (phase !== 'playing') return;
      if (e.repeat) return;
      if (e.key === 'Enter') {
        e.preventDefault();
        return;
      }
      if (e.key.length !== 1) return;
      e.preventDefault();
      handleCharacterInput(e.key);
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [abortToSetup, handleCharacterInput, phase]);

  const totalTyped = totalHits + totalMisses;
  const accuracy   = totalTyped > 0 ? Math.round((totalHits / totalTyped) * 1000) / 10 : 100;
  const traceLeft  = Math.max(0, Math.round(100 - trace));
  const finalRank  = computeBreachRank(completed, currentStage.stage, accuracy, traceLeft);

  // ── SETUP / LOADOUT SCREEN ────────────────────────────────────────────────
  if (phase === 'setup') {
    return (
      <div className="max-w-5xl mx-auto px-4 py-8 space-y-6">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Link
              href="/arcade"
              className="flex items-center gap-1.5 text-xs font-mono text-muted hover:text-correct
                         border border-surface-3 px-2.5 py-1.5 rounded-lg transition-colors"
            >
              <ArrowLeft size={14} /> Arcade
            </Link>
            <div>
              <div className="flex items-center gap-2">
                <Terminal size={18} className="text-emerald-600 dark:text-emerald-400" />
                <h1 className="font-mono text-xl font-bold text-correct tracking-tight">
                  TERMINAL BREACH
                </h1>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30 font-semibold">
                  5 STAGES
                </span>
              </div>
              <p className="text-xs font-mono text-muted mt-0.5">
                Infiltrate 5 layered security nodes across your chosen programming languages before Trace hits 100%.
              </p>
            </div>
          </div>

          <button
            onClick={() => setMuted((m) => !m)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-surface-3
                       font-mono text-xs text-muted hover:text-correct transition-colors"
          >
            {muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
            {muted ? 'Muted' : 'SFX On'}
          </button>
        </div>

        {/* Multi-Language Stack Picker */}
        <section className="rounded-2xl border border-surface-3 bg-surface-1 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-mono text-xs uppercase tracking-wider text-violet-light font-semibold">
                1. Target Stack — Select One or Multiple Languages ({selectedLangs.length} active)
              </h2>
              <p className="text-[11px] font-mono text-muted mt-0.5">
                Mix multiple languages to simulate real polyglot production systems.
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {LANGUAGE_PRESETS.map((preset) => {
                const isExact =
                  preset.langs.length === selectedLangs.length &&
                  preset.langs.every((l) => selectedLangs.includes(l));
                return (
                  <button
                    key={preset.id}
                    onClick={() => setSelectedLangs([...preset.langs])}
                    className={`px-2.5 py-1 rounded-md font-mono text-[11px] border transition-all ${
                      isExact
                        ? 'bg-violet/20 border-violet/50 text-violet-light font-semibold'
                        : 'bg-surface border-surface-3 text-muted hover:text-correct'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {CODE_LANGUAGES.map((lang) => {
              const active = selectedLangs.includes(lang.id);
              return (
                <button
                  key={lang.id}
                  onClick={() => toggleLanguage(lang.id)}
                  className={`flex items-center justify-between px-3.5 py-2.5 rounded-xl border font-mono text-xs transition-all ${
                    active
                      ? 'bg-surface border-emerald-500/60 text-correct shadow-[0_0_16px_-6px_rgba(16,185,129,0.45)]'
                      : 'bg-surface/40 border-surface-3 text-untyped hover:text-muted hover:border-surface-3/80'
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <span
                      className="w-2.5 h-2.5 rounded-full"
                      style={{
                        backgroundColor: active ? lang.color : '#64748b',
                        boxShadow: active ? `0 0 8px ${lang.color}88` : 'none',
                      }}
                    />
                    <span className="font-semibold">{lang.label}</span>
                  </span>
                  <span className="text-[10px] opacity-70">{lang.short}</span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Difficulty Selector */}
        <section className="rounded-2xl border border-surface-3 bg-surface-1 p-5 space-y-3">
          <h2 className="font-mono text-xs uppercase tracking-wider text-violet-light font-semibold">
            2. Security Clearance (Difficulty)
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {(Object.keys(BREACH_DIFFICULTIES) as BreachDifficultyId[]).map((id) => {
              const cfg = BREACH_DIFFICULTIES[id];
              const active = difficulty === id;
              return (
                <button
                  key={id}
                  onClick={() => setDifficulty(id)}
                  className={`text-left p-3.5 rounded-xl border font-mono transition-all ${
                    active
                      ? 'bg-surface border-violet/60 shadow-[0_0_20px_-8px_rgba(139,92,246,0.5)]'
                      : 'bg-surface/40 border-surface-3 hover:border-surface-3/80'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-correct">{cfg.codename}</span>
                    <span
                      className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-surface-2 text-correct border border-surface-3"
                    >
                      {cfg.scoreMultiplier}x
                    </span>
                  </div>
                  <p className="text-[11px] text-muted mt-1.5 leading-relaxed">{cfg.description}</p>
                  <div className="flex items-center gap-2 mt-2.5 text-[10px] text-untyped">
                    <span>Trace {cfg.tracePerSec.toFixed(1)}%/s</span>
                    <span>·</span>
                    <span>{cfg.iceChance > 0 ? 'ICE Active' : 'No ICE'}</span>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* 5-Stage Operation Blueprint */}
        <section className="rounded-2xl border border-surface-3 bg-surface-1 p-5 space-y-3">
          <h2 className="font-mono text-xs uppercase tracking-wider text-violet-light font-semibold">
            3. Operation Topology (5 Escalating Nodes)
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
            {BREACH_STAGES.map((st) => (
              <div
                key={st.stage}
                className={`p-3 rounded-xl border font-mono ${
                  st.isBoss
                    ? 'bg-rose-500/10 border-rose-500/35'
                    : 'bg-surface/60 border-surface-3'
                }`}
              >
                <div className="flex items-center justify-between text-[10px]">
                  <span className={st.isBoss ? 'text-rose-600 dark:text-rose-400 font-bold' : 'text-emerald-600 dark:text-emerald-400 font-semibold'}>
                    {st.nodeCode}
                  </span>
                  {st.isBoss ? <Lock size={11} className="text-rose-600 dark:text-rose-400" /> : <Cpu size={11} className="text-untyped" />}
                </div>
                <div className="text-xs font-bold text-correct mt-1">{st.name}</div>
                <p className="text-[10px] text-muted mt-1 leading-snug">{st.description}</p>
              </div>
            ))}
          </div>
        </section>

        <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
          <div className="text-xs font-mono text-muted">
            Tip: Maintain a <span className="text-emerald-600 dark:text-emerald-400 font-semibold">{diffCfg.overclockStreak}+ char</span> clean
            streak to activate <span className="text-cyan-700 dark:text-cyan-300 font-semibold">OVERCLOCK</span> (0.5x trace speed + 2x score).
          </div>
          <button
            onClick={startOperation}
            className="flex items-center gap-2 px-6 py-3 rounded-xl font-mono text-sm font-bold
                       bg-emerald-600 dark:bg-emerald-500 text-white dark:text-slate-950
                       hover:bg-emerald-500 dark:hover:bg-emerald-400
                       shadow-[0_0_24px_-4px_rgba(16,185,129,0.55)] transition-all"
          >
            <Zap size={16} />
            INITIATE BREACH
            <ChevronRight size={16} />
          </button>
        </div>
      </div>
    );
  }

  // ── MISSION DEBRIEF SCREEN ────────────────────────────────────────────────
  if (phase === 'debrief') {
    return (
      <div className="max-w-4xl mx-auto px-4 py-8 space-y-6">
        <div
          className={`rounded-2xl border p-6 font-mono ${
            completed
              ? 'border-emerald-500/40 bg-emerald-500/10'
              : 'border-rose-500/40 bg-rose-500/10'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 text-xs uppercase tracking-widest">
                {completed ? (
                  <CheckCircle2 size={16} className="text-emerald-600 dark:text-emerald-400" />
                ) : (
                  <ShieldAlert size={16} className="text-rose-600 dark:text-rose-400" />
                )}
                <span className={completed ? 'text-emerald-700 dark:text-emerald-400 font-bold' : 'text-rose-700 dark:text-rose-400 font-bold'}>
                  {completed ? 'KERNEL VAULT EXTRACTED' : 'TRACE DETECTED — CONNECTION SEVERED'}
                </span>
              </div>
              <h2 className="text-2xl font-bold text-correct mt-1">
                {completed ? 'Operation Complete' : `Halted at Stage ${currentStage.stage}: ${currentStage.name}`}
              </h2>
              <p className="text-xs text-muted mt-1">
                {diffCfg.codename} ({diffCfg.label}) · Stack: {selectedLangs.map((l) => langMap[l]?.short).join(' + ')}
              </p>
            </div>

            <div className="text-right">
              <div className="text-[10px] uppercase text-muted">Rank</div>
              <div
                className={`text-4xl font-black tracking-tight ${
                  finalRank.startsWith('S')
                    ? 'text-amber-600 dark:text-amber-400'
                    : finalRank === 'A'
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-violet-light'
                }`}
              >
                {finalRank}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 mt-6">
            {[
              { label: 'Score',        value: score.toLocaleString(), accent: 'text-emerald-600 dark:text-emerald-400' },
              { label: 'Net WPM',      value: `${liveWpm}`,           accent: 'text-correct' },
              { label: 'Accuracy',     value: `${accuracy}%`,         accent: 'text-correct' },
              { label: 'Max Streak',   value: `${maxCombo}x`,         accent: 'text-amber-600 dark:text-amber-400' },
              { label: 'Trace Margin', value: `${traceLeft}%`,        accent: traceLeft > 25 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400' },
            ].map((stat) => (
              <div key={stat.label} className="rounded-xl bg-surface/90 border border-surface-3 p-3">
                <div className="text-[10px] uppercase text-muted">{stat.label}</div>
                <div className={`text-lg font-bold mt-0.5 ${stat.accent}`}>{stat.value}</div>
              </div>
            ))}
          </div>

          {xpAwarded !== null && (
            <div className="mt-4 inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-violet/15 border border-violet/30 text-xs text-violet-light">
              <Trophy size={14} /> +{xpAwarded} Keystra XP saved to your profile
            </div>
          )}
          {submitting && (
            <div className="mt-4 text-xs text-muted">Syncing mission telemetry…</div>
          )}
          {!token && (
            <div className="mt-4 text-xs text-muted">
              Personal best saved locally. <Link href="/login" className="text-violet-light underline">Sign in</Link> to earn XP and post to global Arcade Leaderboards.
            </div>
          )}
        </div>

        {/* Stage Splits */}
        {splits.length > 0 && (
          <div className="rounded-2xl border border-surface-3 bg-surface-1 p-5 font-mono">
            <h3 className="text-xs uppercase tracking-wider text-muted mb-3">Node Split Telemetry</h3>
            <div className="space-y-2">
              {splits.map((s) => (
                <div
                  key={s.stage}
                  className="flex items-center justify-between text-xs px-3 py-2 rounded-lg bg-surface border border-surface-3"
                >
                  <span className="text-correct font-semibold">
                    Stage {s.stage} · {s.name}
                  </span>
                  <div className="flex items-center gap-4 text-muted">
                    <span><strong className="text-emerald-600 dark:text-emerald-400">{s.wpm}</strong> WPM</span>
                    <span><strong className="text-correct">{s.accuracy}%</strong> acc</span>
                    <span>{s.timeSec}s</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <button
            onClick={startOperation}
            className="flex items-center gap-2 px-5 py-2.5 rounded-xl font-mono text-xs font-bold
                       bg-emerald-600 dark:bg-emerald-500 text-white dark:text-slate-950
                       hover:bg-emerald-500 dark:hover:bg-emerald-400 transition-colors"
          >
            <RotateCcw size={14} /> Re-Run Operation
          </button>
          <button
            onClick={() => setPhase('setup')}
            className="px-4 py-2.5 rounded-xl font-mono text-xs border border-surface-3
                       text-correct hover:bg-surface-2 transition-colors"
          >
            Modify Stack / Difficulty
          </button>
          <Link
            href="/arcade"
            className="px-4 py-2.5 rounded-xl font-mono text-xs text-muted hover:text-correct transition-colors"
          >
            Back to Arcade
          </Link>
        </div>
      </div>
    );
  }

  // ── ACTIVE GAMEPLAY + STAGE TRANSITION HUD ────────────────────────────────
  const traceColor =
    trace >= 75 ? 'bg-rose-500' : trace >= 45 ? 'bg-amber-500' : 'bg-emerald-500';
  const ocPct = Math.min(100, Math.round((streak / diffCfg.overclockStreak) * 100));

  return (
    <div
      className="max-w-5xl mx-auto px-4 py-6 space-y-4"
      onClick={() => mobileInputRef.current?.focus()}
    >
      {/* Hidden input enables mobile/touch virtual keyboards cleanly */}
      <input
        ref={mobileInputRef}
        type="text"
        aria-label="Terminal Breach typing input"
        className="sr-only"
        autoCapitalize="off"
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        onChange={(e) => {
          const val = e.target.value;
          e.target.value = '';
          if (phase !== 'playing' || !val) return;
          for (const ch of val) handleCharacterInput(ch);
        }}
      />

      {/* Top 5-Node Pipeline + Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 flex-wrap">
          {BREACH_STAGES.map((st, idx) => {
            const done = idx < stageIdx;
            const active = idx === stageIdx;
            return (
              <div
                key={st.stage}
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg font-mono text-[11px] border transition-all ${
                  done
                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-400'
                    : active
                    ? st.isBoss
                      ? 'bg-rose-500/15 border-rose-500/50 text-rose-700 dark:text-rose-300 font-bold'
                      : 'bg-violet/20 border-violet/50 text-violet-light font-bold'
                    : 'bg-surface-2/40 border-surface-3 text-untyped'
                }`}
              >
                <span>{done ? '✓' : st.stage}</span>
                <span className="hidden sm:inline">{st.nodeCode}</span>
              </div>
            );
          })}
        </div>

        <div className="flex items-center gap-2 font-mono text-xs">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setMuted((m) => !m);
              e.currentTarget.blur();
            }}
            className="p-2 rounded-lg border border-surface-3 text-muted hover:text-correct"
            title="Toggle SFX"
          >
            {muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              e.currentTarget.blur();
              abortToSetup();
            }}
            className="px-3 py-1.5 rounded-lg border border-surface-3 text-muted hover:text-rose-600 dark:hover:text-rose-400 transition-colors"
          >
            Esc · Abort
          </button>
        </div>
      </div>

      {/* Live Telemetry Bar */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono">
        <div className="rounded-xl border border-surface-3 bg-surface-1 p-3">
          <div className="text-[10px] uppercase text-muted">Score</div>
          <div className="text-xl font-bold text-emerald-600 dark:text-emerald-400">{score.toLocaleString()}</div>
        </div>
        <div className="rounded-xl border border-surface-3 bg-surface-1 p-3">
          <div className="text-[10px] uppercase text-muted">Streak / Overclock</div>
          <div className="flex items-center justify-between mt-0.5">
            <span className={`text-xl font-bold ${overclock ? 'text-cyan-700 dark:text-cyan-300' : 'text-correct'}`}>
              {streak}x
            </span>
            {overclock ? (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-cyan-500/20 text-cyan-800 dark:text-cyan-300 border border-cyan-500/40 font-semibold animate-pulse">
                2X OVERCLOCK
              </span>
            ) : (
              <span className="text-[10px] text-untyped">{ocPct}%</span>
            )}
          </div>
          <div className="h-1 bg-surface-3 rounded-full overflow-hidden mt-1.5">
            <div
              className={`h-full transition-all duration-100 ${overclock ? 'bg-cyan-500' : 'bg-violet'}`}
              style={{ width: `${overclock ? 100 : ocPct}%` }}
            />
          </div>
        </div>
        <div className="rounded-xl border border-surface-3 bg-surface-1 p-3">
          <div className="text-[10px] uppercase text-muted">Speed</div>
          <div className="text-xl font-bold text-correct">
            {liveWpm} <span className="text-xs text-muted font-normal">WPM</span>
          </div>
        </div>
        <div className="rounded-xl border border-surface-3 bg-surface-1 p-3">
          <div className="text-[10px] uppercase text-muted">Accuracy</div>
          <div className="text-xl font-bold text-correct">{accuracy}%</div>
        </div>
      </div>

      {/* Trace Meter */}
      <div className="rounded-xl border border-surface-3 bg-surface-1 p-3.5 font-mono">
        <div className="flex items-center justify-between text-xs mb-1.5">
          <span className="flex items-center gap-2 font-semibold text-correct">
            <ShieldAlert size={14} className={trace >= 70 ? 'text-rose-500 animate-pulse' : 'text-amber-500'} />
            ACTIVE TRACE DETECTION
            {overclock && (
              <span className="text-[10px] text-cyan-700 dark:text-cyan-300 font-semibold">(0.5x trace speed)</span>
            )}
          </span>
          <span className={`font-bold ${trace >= 75 ? 'text-rose-600 dark:text-rose-400' : 'text-correct'}`}>
            {trace.toFixed(1)}%
          </span>
        </div>
        <div className="h-2.5 w-full rounded-full bg-surface-3 overflow-hidden">
          <div
            className={`h-full transition-all duration-75 ${traceColor}`}
            style={{ width: `${Math.min(100, trace)}%` }}
          />
        </div>
      </div>

      {/* Dedicated Dark Tactical Terminal Window (high contrast in both Light & Dark themes) */}
      <div
        className={`relative rounded-2xl border overflow-hidden font-mono transition-all duration-150 bg-[#0b0f17] text-slate-100 ${
          errorFlash
            ? 'border-rose-500 shadow-[0_0_32px_-6px_rgba(244,63,94,0.7)]'
            : activePrompt?.isIce
            ? 'border-rose-500/80 shadow-[0_0_28px_-6px_rgba(244,63,94,0.5)]'
            : overclock
            ? 'border-cyan-400/70 shadow-[0_0_32px_-8px_rgba(34,211,238,0.5)]'
            : 'border-slate-700/80'
        }`}
      >
        {/* Terminal title bar */}
        <div className="flex items-center justify-between px-4 py-2.5 border-b border-slate-800 bg-[#111827] text-xs">
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-rose-500/85" />
            <span className="w-2.5 h-2.5 rounded-full bg-amber-400/85" />
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-400/85" />
            <span className="ml-2 text-slate-400">
              root@keystra:~/{currentStage.nodeCode.toLowerCase()} — {currentStage.name}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            {prompts.map((_, i) => (
              <span
                key={i}
                className={`h-1.5 rounded-full transition-all ${
                  i < promptIdx
                    ? 'w-4 bg-emerald-400'
                    : i === promptIdx
                    ? 'w-6 bg-violet-400'
                    : 'w-2 bg-slate-700'
                }`}
              />
            ))}
          </div>
        </div>

        {/* Terminal body */}
        <div className="p-6 min-h-[260px] flex flex-col justify-between gap-6">
          {/* Scrolling history log */}
          <div className="space-y-1.5 min-h-[76px]">
            {log.length === 0 ? (
              <div className="text-xs text-slate-400">
                &gt; Establishing encrypted tunnel [{diffCfg.codename}]… type the exact payload below.
              </div>
            ) : (
              log.map((entry) => (
                <div key={entry.id} className="flex items-center gap-2 text-xs text-slate-400 truncate">
                  <span className="text-emerald-400 font-bold">[OK]</span>
                  <span className="px-1.5 py-0.5 rounded bg-slate-800 text-[10px] text-slate-300">
                    {entry.lang}
                  </span>
                  <span className="truncate">{entry.text}</span>
                </div>
              ))
            )}
          </div>

          {/* Active Payload */}
          {phase === 'stage-clear' ? (
            <div className="py-6 text-center space-y-2">
              <div className="text-xs uppercase tracking-widest text-emerald-400 font-bold">
                {currentStage.nodeCode} BREACHED
              </div>
              <div className="text-xl font-bold text-white">
                Escalating to Stage {stageIdx + 2}: {BREACH_STAGES[stageIdx + 1]?.name}…
              </div>
            </div>
          ) : activePrompt ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between text-xs">
                {activePrompt.isIce ? (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-rose-500/20 border border-rose-500/50 text-rose-300 font-bold animate-pulse">
                    <ShieldAlert size={13} /> ICE INTRUSION DETECTED — TYPE OVERRIDE NOW
                  </span>
                ) : (
                  <span
                    className="inline-flex items-center gap-2 px-2.5 py-1 rounded-md border text-[11px] font-semibold"
                    style={{
                      borderColor: `${langMap[activePrompt.lang]?.color ?? '#38bdf8'}55`,
                      backgroundColor: `${langMap[activePrompt.lang]?.color ?? '#38bdf8'}18`,
                      color: langMap[activePrompt.lang]?.color ?? '#38bdf8',
                    }}
                  >
                    {langMap[activePrompt.lang]?.label ?? activePrompt.lang} Payload
                  </span>
                )}
                <span className="text-[11px] text-slate-400">
                  {charIdx} / {activePrompt.code.length} chars
                </span>
              </div>

              <div className="p-4 rounded-xl bg-[#070a10] border border-slate-800 text-lg sm:text-xl leading-relaxed tracking-wide break-all select-none">
                <span className="text-emerald-400 mr-2 select-none">$</span>
                {activePrompt.code.split('').map((ch, idx) => {
                  const isTyped = idx < charIdx;
                  const isCur   = idx === charIdx;
                  return (
                    <span
                      key={idx}
                      className={
                        isTyped
                          ? overclock
                            ? 'text-cyan-300'
                            : 'text-emerald-400'
                          : isCur
                          ? errorFlash
                            ? 'bg-rose-500 text-white rounded px-0.5'
                            : 'bg-violet-600 text-white rounded px-0.5 shadow-[0_0_12px_rgba(139,92,246,0.9)]'
                          : 'text-slate-400'
                      }
                    >
                      {ch === ' ' && isCur ? '␣' : ch}
                    </span>
                  );
                })}
              </div>
            </div>
          ) : null}

          <div className="flex items-center justify-between text-[11px] text-slate-400 border-t border-slate-800 pt-3">
            <span>Start typing — every character executes live on the wire (tap terminal on touch devices).</span>
            <span>Stage {currentStage.stage} / {BREACH_STAGES.length}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
