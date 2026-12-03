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
import { useUserStore, selectTokens } from '@/store/userStore';

type Phase = 'setup' | 'playing' | 'stage-clear' | 'debrief';

interface StageSplit {
  stage:    number;
  name:     string;
  wpm:      number;
  accuracy: number;
  timeSec:  number;
}

interface LogEntry {
  id:    number;
  lang:  string;
  text:  string;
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

  // Loadout state
  const [selectedLangs, setSelectedLangs] = useState<CodeLangId[]>(['typescript', 'python', 'bash']);
  const [difficulty, setDifficulty]       = useState<BreachDifficultyId>('normal');
  const [muted, setMuted]                 = useState(false);

  // Run state
  const [phase, setPhase]                 = useState<Phase>('setup');
  const [stageIdx, setStageIdx]           = useState(0); // 0..4
  const [prompts, setPrompts]             = useState<BreachPrompt[]>([]);
  const [promptIdx, setPromptIdx]         = useState(0);
  const [charIdx, setCharIdx]             = useState(0);
  const [trace, setTrace]                 = useState(0); // 0..100
  const [score, setScore]                 = useState(0);
  const [streak, setStreak]               = useState(0);
  const [maxCombo, setMaxCombo]           = useState(0);
  const [overclock, setOverclock]         = useState(false);
  const [errorFlash, setErrorFlash]       = useState(false);
  const [log, setLog]                     = useState<LogEntry[]>([]);
  const [splits, setSplits]               = useState<StageSplit[]>([]);
  const [completed, setCompleted]         = useState(false);

  // Counters for accurate WPM / accuracy
  const [totalHits, setTotalHits]         = useState(0);
  const [totalMisses, setTotalMisses]     = useState(0);
  const [liveWpm, setLiveWpm]             = useState(0);
  const [xpAwarded, setXpAwarded]         = useState<number | null>(null);
  const [submitting, setSubmitting]       = useState(false);

  // Mutable refs for 60fps tick & instant keyboard callbacks
  const runStartMsRef    = useRef<number>(0);
  const stageStartMsRef  = useRef<number>(0);
  const stageHitsRef     = useRef<number>(0);
  const stageMissesRef   = useRef<number>(0);
  const totalHitsRef     = useRef<number>(0);
  const totalMissesRef   = useRef<number>(0);
  const traceRef         = useRef<number>(0);
  const scoreRef         = useRef<number>(0);
  const streakRef        = useRef<number>(0);
  const maxComboRef      = useRef<number>(0);
  const overclockRef     = useRef<boolean>(false);
  const logCounterRef    = useRef<number>(1);
  const submittedRef     = useRef<boolean>(false);

  const diffCfg      = BREACH_DIFFICULTIES[difficulty];
  const currentStage = BREACH_STAGES[stageIdx] ?? BREACH_STAGES[0];
  const activePrompt = prompts[promptIdx];

  const langMap = useMemo(() => {
    const m: Record<string, { label: string; short: string; color: string }> = {};
    for (const l of CODE_LANGUAGES) m[l.id] = l;
    return m;
  }, []);

  const toggleLanguage = (id: CodeLangId) => {
    setSelectedLangs((prev) => {
      if (prev.includes(id)) {
        if (prev.length === 1) return prev; // always keep at least 1 language
        return prev.filter((x) => x !== id);
      }
      return [...prev, id];
    });
  };

  const finishRun = useCallback(
    async (didComplete: boolean, finalStageNumber: number, finalSplits: StageSplit[]) => {
      if (submittedRef.current) return;
      submittedRef.current = true;

      setCompleted(didComplete);
      setPhase('debrief');

      if (didComplete) {
        playVaultUnlocked(muted);
      } else {
        playTraceDetected(muted);
      }

      const elapsedMin = Math.max(0.05, (performance.now() - runStartMsRef.current) / 60_000);
      const finalWpm   = Math.round((totalHitsRef.current / 5) / elapsedMin);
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

      saveLocalArcadeBest('terminal-breach', {
        score:        finalScore,
        rank,
        stageReached: finalStageNumber,
        completed:    didComplete,
        wpm:          finalWpm,
        maxCombo:     maxComboRef.current,
      });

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
        } catch {
          setXpAwarded(null);
        } finally {
          setSubmitting(false);
        }
      }
    },
    [diffCfg.scoreMultiplier, difficulty, muted, selectedLangs, token],
  );

  const loadStage = useCallback(
    (idx: number) => {
      const stageSpec = BREACH_STAGES[idx];
      const count = stageSpec.isBoss ? 3 : diffCfg.promptsPerStage;
      const nextPrompts = pickBreachPrompts(selectedLangs, stageSpec.stage, count, diffCfg.iceChance);
      setStageIdx(idx);
      setPrompts(nextPrompts);
      setPromptIdx(0);
      setCharIdx(0);
      stageStartMsRef.current = performance.now();
      stageHitsRef.current = 0;
      stageMissesRef.current = 0;
      setPhase('playing');
      if (nextPrompts[0]?.isIce) {
        playIceAlert(muted);
      }
    },
    [diffCfg.iceChance, diffCfg.promptsPerStage, muted, selectedLangs],
  );

  const startOperation = useCallback(() => {
    const now = performance.now();
    runStartMsRef.current = now;
    stageStartMsRef.current = now;
    stageHitsRef.current = 0;
    stageMissesRef.current = 0;
    totalHitsRef.current = 0;
    totalMissesRef.current = 0;
    traceRef.current = 0;
    scoreRef.current = 0;
    streakRef.current = 0;
    maxComboRef.current = 0;
    overclockRef.current = false;
    submittedRef.current = false;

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
  }, [loadStage]);

  // Real-time Trace ticker (requestAnimationFrame for smooth 60fps meter)
  useEffect(() => {
    if (phase !== 'playing') return;
    let rafId = 0;
    let lastTs = performance.now();

    const tick = (now: number) => {
      const dtSec = Math.min(0.1, (now - lastTs) / 1000);
      lastTs = now;

      const iceBoost = activePrompt?.isIce ? 1.55 : 1.0;
      const ocScale  = overclockRef.current ? 0.5 : 1.0;
      const delta    = diffCfg.tracePerSec * currentStage.traceScale * iceBoost * ocScale * dtSec;

      traceRef.current = Math.min(100, traceRef.current + delta);
      setTrace(traceRef.current);

      // Update live WPM
      const elapsedMin = Math.max(0.03, (now - runStartMsRef.current) / 60_000);
      setLiveWpm(Math.round((totalHitsRef.current / 5) / elapsedMin));

      if (traceRef.current >= 100) {
        void finishRun(false, currentStage.stage, splits);
        return;
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [activePrompt?.isIce, currentStage.stage, currentStage.traceScale, diffCfg.tracePerSec, finishRun, phase, splits]);

  // Global zero-latency keyboard capture during active play
  useEffect(() => {
    if (phase !== 'playing' || !activePrompt) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        setPhase('setup');
        return;
      }

      // Ignore non-printable modifier/navigation keys
      if (e.key.length !== 1) return;
      e.preventDefault();

      const expected = activePrompt.code[charIdx];
      if (!expected) return;

      if (e.key === expected) {
        totalHitsRef.current += 1;
        stageHitsRef.current += 1;
        streakRef.current += 1;
        if (streakRef.current > maxComboRef.current) {
          maxComboRef.current = streakRef.current;
          setMaxCombo(maxComboRef.current);
        }

        // Check Overclock activation
        if (!overclockRef.current && streakRef.current >= diffCfg.overclockStreak) {
          overclockRef.current = true;
          setOverclock(true);
          playOverclockActivated(muted);
        } else {
          playTerminalKey(streakRef.current, overclockRef.current, muted);
        }

        const charPoints = Math.round(
          (12 + Math.min(30, streakRef.current)) *
            (overclockRef.current ? 2 : 1) *
            (activePrompt.isIce ? 1.5 : 1) *
            diffCfg.scoreMultiplier,
        );
        scoreRef.current += charPoints;

        setTotalHits(totalHitsRef.current);
        setStreak(streakRef.current);
        setScore(scoreRef.current);

        const nextCharIdx = charIdx + 1;
        if (nextCharIdx >= activePrompt.code.length) {
          // Prompt cracked!
          const bonus = Math.round((activePrompt.isIce ? 420 : 240) * diffCfg.scoreMultiplier);
          scoreRef.current += bonus;
          setScore(scoreRef.current);

          // Cool down trace on clean prompt clear
          const cooldown = activePrompt.isIce ? diffCfg.traceClearBonus * 1.5 : diffCfg.traceClearBonus;
          traceRef.current = Math.max(0, traceRef.current - cooldown);
          setTrace(traceRef.current);

          setLog((prev) => [
            ...prev.slice(-4),
            {
              id:    logCounterRef.current++,
              lang:  activePrompt.isIce ? 'ICE' : (langMap[activePrompt.lang]?.short ?? activePrompt.lang),
              text:  activePrompt.code,
              isIce: activePrompt.isIce,
            },
          ]);

          const nextPromptIdx = promptIdx + 1;
          if (nextPromptIdx < prompts.length) {
            setPromptIdx(nextPromptIdx);
            setCharIdx(0);
            if (prompts[nextPromptIdx]?.isIce) {
              playIceAlert(muted);
            } else {
              playNodeBreached(muted);
            }
          } else {
            // Stage cleared!
            const stageSec = Math.max(0.5, (performance.now() - stageStartMsRef.current) / 1000);
            const stWpm    = Math.round((stageHitsRef.current / 5) / (stageSec / 60));
            const stTotal  = stageHitsRef.current + stageMissesRef.current;
            const stAcc    = stTotal > 0 ? Math.round((stageHitsRef.current / stTotal) * 100) : 100;
            const nextSplits: StageSplit[] = [
              ...splits,
              {
                stage:    currentStage.stage,
                name:     currentStage.name,
                wpm:      stWpm,
                accuracy: stAcc,
                timeSec:  Math.round(stageSec * 10) / 10,
              },
            ];
            setSplits(nextSplits);

            const stageClearBonus = Math.round(600 * currentStage.stage * diffCfg.scoreMultiplier);
            scoreRef.current += stageClearBonus;
            setScore(scoreRef.current);

            if (stageIdx + 1 >= BREACH_STAGES.length) {
              void finishRun(true, currentStage.stage, nextSplits);
            } else {
              playNodeBreached(muted);
              // Partial trace relief between stages
              traceRef.current = Math.max(0, traceRef.current - 12);
              setTrace(traceRef.current);
              setPhase('stage-clear');
              window.setTimeout(() => {
                loadStage(stageIdx + 1);
              }, 1150);
            }
          }
        } else {
          setCharIdx(nextCharIdx);
        }
      } else {
        // Typo: trace spike + break Overclock + glitch pulse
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
        playTerminalError(muted);
        window.setTimeout(() => setErrorFlash(false), 160);

        if (traceRef.current >= 100) {
          void finishRun(false, currentStage.stage, splits);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activePrompt,
    charIdx,
    currentStage.name,
    currentStage.stage,
    diffCfg.overclockStreak,
    diffCfg.scoreMultiplier,
    diffCfg.traceClearBonus,
    diffCfg.traceErrorPenalty,
    finishRun,
    langMap,
    loadStage,
    muted,
    phase,
    promptIdx,
    prompts,
    splits,
    stageIdx,
  ]);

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
                <Terminal size={18} className="text-emerald-400" />
                <h1 className="font-mono text-xl font-bold text-correct tracking-tight">
                  TERMINAL BREACH
                </h1>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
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
        <section className="rounded-2xl border border-surface-3 bg-surface-2/60 p-5 space-y-4">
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
                        ? 'bg-violet/20 border-violet/50 text-violet-light'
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
                      ? 'bg-surface border-emerald-500/50 text-correct shadow-[0_0_16px_-6px_rgba(16,185,129,0.45)]'
                      : 'bg-surface/40 border-surface-3 text-untyped hover:text-muted hover:border-surface-3/80'
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <span
                      className="w-2.5 h-2.5 rounded-full"
                      style={{
                        backgroundColor: active ? lang.color : '#475569',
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
        <section className="rounded-2xl border border-surface-3 bg-surface-2/60 p-5 space-y-3">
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
                      className="text-[10px] font-bold px-1.5 py-0.5 rounded"
                      style={{ backgroundColor: `${cfg.accent}22`, color: cfg.accent }}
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
        <section className="rounded-2xl border border-surface-3 bg-surface-2/60 p-5 space-y-3">
          <h2 className="font-mono text-xs uppercase tracking-wider text-violet-light font-semibold">
            3. Operation Topology (5 Escalating Nodes)
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
            {BREACH_STAGES.map((st) => (
              <div
                key={st.stage}
                className={`p-3 rounded-xl border font-mono ${
                  st.isBoss
                    ? 'bg-rose-500/10 border-rose-500/30'
                    : 'bg-surface/60 border-surface-3'
                }`}
              >
                <div className="flex items-center justify-between text-[10px]">
                  <span className={st.isBoss ? 'text-rose-400 font-bold' : 'text-emerald-400'}>
                    {st.nodeCode}
                  </span>
                  {st.isBoss ? <Lock size={11} className="text-rose-400" /> : <Cpu size={11} className="text-untyped" />}
                </div>
                <div className="text-xs font-bold text-correct mt-1">{st.name}</div>
                <p className="text-[10px] text-muted mt-1 leading-snug">{st.description}</p>
              </div>
            ))}
          </div>
        </section>

        <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
          <div className="text-xs font-mono text-muted">
            Tip: Maintain a <span className="text-emerald-400 font-semibold">{diffCfg.overclockStreak}+ char</span> clean
            streak to activate <span className="text-emerald-400 font-semibold">OVERCLOCK</span> (0.5x trace speed + 2x score).
          </div>
          <button
            onClick={startOperation}
            className="flex items-center gap-2 px-6 py-3 rounded-xl font-mono text-sm font-bold
                       bg-emerald-500 text-slate-950 hover:bg-emerald-400
                       shadow-[0_0_24px_-4px_rgba(16,185,129,0.65)] transition-all"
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
              ? 'border-emerald-500/40 bg-emerald-500/5'
              : 'border-rose-500/40 bg-rose-500/5'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 text-xs uppercase tracking-widest">
                {completed ? (
                  <CheckCircle2 size={16} className="text-emerald-400" />
                ) : (
                  <ShieldAlert size={16} className="text-rose-400" />
                )}
                <span className={completed ? 'text-emerald-400 font-bold' : 'text-rose-400 font-bold'}>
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

            <div className="flex items-center gap-4">
              <div className="text-right">
                <div className="text-[10px] uppercase text-muted">Rank</div>
                <div
                  className={`text-4xl font-black tracking-tight ${
                    finalRank.startsWith('S')
                      ? 'text-amber-400'
                      : finalRank === 'A'
                      ? 'text-emerald-400'
                      : 'text-violet-light'
                  }`}
                >
                  {finalRank}
                </div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 mt-6">
            {[
              { label: 'Score',        value: score.toLocaleString(), accent: 'text-emerald-400' },
              { label: 'Net WPM',      value: `${liveWpm}`,           accent: 'text-correct' },
              { label: 'Accuracy',     value: `${accuracy}%`,         accent: 'text-correct' },
              { label: 'Max Streak',   value: `${maxCombo}x`,         accent: 'text-amber-400' },
              { label: 'Trace Margin', value: `${traceLeft}%`,        accent: traceLeft > 25 ? 'text-emerald-400' : 'text-rose-400' },
            ].map((stat) => (
              <div key={stat.label} className="rounded-xl bg-surface/80 border border-surface-3 p-3">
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
          <div className="rounded-2xl border border-surface-3 bg-surface-2/60 p-5 font-mono">
            <h3 className="text-xs uppercase tracking-wider text-muted mb-3">Node Split Telemetry</h3>
            <div className="space-y-2">
              {splits.map((s) => (
                <div
                  key={s.stage}
                  className="flex items-center justify-between text-xs px-3 py-2 rounded-lg bg-surface/70 border border-surface-3"
                >
                  <span className="text-correct font-semibold">
                    Stage {s.stage} · {s.name}
                  </span>
                  <div className="flex items-center gap-4 text-muted">
                    <span><strong className="text-emerald-400">{s.wpm}</strong> WPM</span>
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
                       bg-emerald-500 text-slate-950 hover:bg-emerald-400 transition-colors"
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
    trace >= 75 ? 'bg-rose-500' : trace >= 45 ? 'bg-amber-400' : 'bg-emerald-400';

  const ocPct = Math.min(100, Math.round((streak / diffCfg.overclockStreak) * 100));

  return (
    <div className="max-w-5xl mx-auto px-4 py-6 space-y-4">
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
                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-400'
                    : active
                    ? st.isBoss
                      ? 'bg-rose-500/20 border-rose-500/50 text-rose-300 font-bold'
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
            onClick={() => setMuted((m) => !m)}
            className="p-2 rounded-lg border border-surface-3 text-muted hover:text-correct"
            title="Toggle SFX"
          >
            {muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
          </button>
          <button
            onClick={() => setPhase('setup')}
            className="px-3 py-1.5 rounded-lg border border-surface-3 text-muted hover:text-rose-400 transition-colors"
          >
            Esc · Abort
          </button>
        </div>
      </div>

      {/* Live Telemetry Bar */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono">
        <div className="rounded-xl border border-surface-3 bg-surface-2/60 p-3">
          <div className="text-[10px] uppercase text-muted">Score</div>
          <div className="text-xl font-bold text-emerald-400">{score.toLocaleString()}</div>
        </div>
        <div className="rounded-xl border border-surface-3 bg-surface-2/60 p-3">
          <div className="text-[10px] uppercase text-muted">Streak / Overclock</div>
          <div className="flex items-center justify-between mt-0.5">
            <span className={`text-xl font-bold ${overclock ? 'text-cyan-300' : 'text-correct'}`}>
              {streak}x
            </span>
            {overclock ? (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-cyan-500/20 text-cyan-300 border border-cyan-400/40 animate-pulse">
                2X OVERCLOCK
              </span>
            ) : (
              <span className="text-[10px] text-untyped">{ocPct}%</span>
            )}
          </div>
          <div className="h-1 bg-surface-3 rounded-full overflow-hidden mt-1.5">
            <div
              className={`h-full transition-all duration-100 ${overclock ? 'bg-cyan-400' : 'bg-violet'}`}
              style={{ width: `${overclock ? 100 : ocPct}%` }}
            />
          </div>
        </div>
        <div className="rounded-xl border border-surface-3 bg-surface-2/60 p-3">
          <div className="text-[10px] uppercase text-muted">Speed</div>
          <div className="text-xl font-bold text-correct">
            {liveWpm} <span className="text-xs text-muted font-normal">WPM</span>
          </div>
        </div>
        <div className="rounded-xl border border-surface-3 bg-surface-2/60 p-3">
          <div className="text-[10px] uppercase text-muted">Accuracy</div>
          <div className="text-xl font-bold text-correct">{accuracy}%</div>
        </div>
      </div>

      {/* Trace Meter */}
      <div className="rounded-xl border border-surface-3 bg-surface-2/70 p-3.5 font-mono">
        <div className="flex items-center justify-between text-xs mb-1.5">
          <span className="flex items-center gap-2 font-semibold text-correct">
            <ShieldAlert size={14} className={trace >= 70 ? 'text-rose-400 animate-pulse' : 'text-amber-400'} />
            ACTIVE TRACE DETECTION
            {overclock && (
              <span className="text-[10px] text-cyan-300 font-normal">(0.5x trace speed)</span>
            )}
          </span>
          <span className={`font-bold ${trace >= 75 ? 'text-rose-400' : 'text-correct'}`}>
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

      {/* Main Tactical Terminal Window */}
      <div
        className={`relative rounded-2xl border overflow-hidden font-mono transition-all duration-150 ${
          errorFlash
            ? 'border-rose-500 bg-rose-950/20 shadow-[0_0_32px_-6px_rgba(244,63,94,0.6)]'
            : activePrompt?.isIce
            ? 'border-rose-500/70 bg-surface-2/90 shadow-[0_0_28px_-6px_rgba(244,63,94,0.45)]'
            : overclock
            ? 'border-cyan-400/60 bg-surface-2/90 shadow-[0_0_32px_-8px_rgba(34,211,238,0.45)]'
            : 'border-surface-3 bg-surface-2/85'
        }`}
      >
        {/* Terminal title bar */}
        <div className="flex items-center justify-between px-4 py-2.5 border-b border-surface-3 bg-surface/70 text-xs">
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-rose-500/80" />
            <span className="w-2.5 h-2.5 rounded-full bg-amber-400/80" />
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-400/80" />
            <span className="ml-2 text-muted">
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
                    ? 'w-6 bg-violet-light'
                    : 'w-2 bg-surface-3'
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
              <div className="text-xs text-untyped">
                &gt; Establishing encrypted tunnel [{diffCfg.codename}]… type the exact payload below.
              </div>
            ) : (
              log.map((entry) => (
                <div key={entry.id} className="flex items-center gap-2 text-xs text-untyped/80 truncate">
                  <span className="text-emerald-400 font-bold">[OK]</span>
                  <span className="px-1.5 py-0.2 rounded bg-surface-3 text-[10px] text-muted">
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
              <div className="text-xl font-bold text-correct">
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
                      backgroundColor: `${langMap[activePrompt.lang]?.color ?? '#38bdf8'}15`,
                      color: langMap[activePrompt.lang]?.color ?? '#38bdf8',
                    }}
                  >
                    {langMap[activePrompt.lang]?.label ?? activePrompt.lang} Payload
                  </span>
                )}
                <span className="text-[11px] text-muted">
                  {charIdx} / {activePrompt.code.length} chars
                </span>
              </div>

              <div className="p-4 rounded-xl bg-surface/90 border border-surface-3 text-lg sm:text-xl leading-relaxed tracking-wide break-all select-none">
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
                            : 'bg-violet/80 text-white rounded px-0.5 shadow-[0_0_12px_rgba(139,92,246,0.9)]'
                          : 'text-untyped/90'
                      }
                    >
                      {ch === ' ' && isCur ? '␣' : ch}
                    </span>
                  );
                })}
              </div>
            </div>
          ) : null}

          <div className="flex items-center justify-between text-[11px] text-untyped border-t border-surface-3/60 pt-3">
            <span>Just start typing — every character executes live on the wire.</span>
            <span>Stage {currentStage.stage} / {BREACH_STAGES.length}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
