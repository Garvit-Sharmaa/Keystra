'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Music,
  Volume2,
  VolumeX,
  RotateCcw,
  ChevronRight,
  Trophy,
  ArrowLeft,
  Sparkles,
  Activity,
} from 'lucide-react';
import {
  CADENCE_TRACKS,
  CadenceAudioEngine,
  type CadenceTrackId,
  type HitJudgment,
} from '@/lib/arcadeAudio';
import {
  CADENCE_DIFFICULTIES,
  generateCadenceSequence,
  saveLocalArcadeBest,
  type CadenceDifficultyId,
} from '@/lib/arcadeCorpus';
import { arcadeApi } from '@/lib/api';
import { useUserStore, selectTokens, selectUser } from '@/store/userStore';
import { useAnalyticsStore } from '@/store/analyticsStore';

type Phase = 'setup' | 'playing' | 'debrief';

interface BeatNote {
  id:           number;
  char:         string;
  wordIdx:      number;
  word:         string;
  wordStartSec: number; // fixed anchor for the word banner (never jumps mid-word)
  charInWord:   number;
  targetSec:    number;
  act:          1 | 2 | 3;
  state:        'pending' | 'perfect' | 'great' | 'good' | 'miss';
  offsetMs?:    number;
}

interface RippleFx {
  x:         number;
  y:         number;
  radius:    number;
  maxRadius: number;
  alpha:     number;
  color:     string;
}

interface FloatingJudge {
  text:  string;
  color: string;
  y:     number;
  alpha: number;
}

const ACT_LABELS: Record<1 | 2 | 3, string> = {
  1: 'ACT I · INTRO',
  2: 'ACT II · THE DROP',
  3: 'ACT III · ENCORE',
};

function computeCadenceRank(rhythmPct: number, accPct: number): 'S+' | 'S' | 'A' | 'B' | 'C' {
  const composite = rhythmPct * 0.65 + accPct * 0.35;
  if (composite >= 95) return 'S+';
  if (composite >= 88) return 'S';
  if (composite >= 78) return 'A';
  if (composite >= 65) return 'B';
  return 'C';
}

export function CadenceGame() {
  const token = useUserStore(selectTokens)?.accessToken;
  const user  = useUserStore(selectUser);

  const [trackId, setTrackId]       = useState<CadenceTrackId>('synthwave');
  const [difficulty, setDifficulty] = useState<CadenceDifficultyId>('groove');
  const [muted, setMuted]           = useState(false);
  const [phase, setPhase]           = useState<Phase>('setup');

  // HUD state
  const [score, setScore]             = useState(0);
  const [combo, setCombo]             = useState(0);
  const [maxCombo, setMaxCombo]       = useState(0);
  const [currentAct, setCurrentAct]   = useState<1 | 2 | 3>(1);
  const [progressPct, setProgressPct] = useState(0);
  const [counts, setCounts]           = useState({ perfect: 0, great: 0, good: 0, miss: 0 });
  const [avgOffsetMs, setAvgOffsetMs] = useState(0);
  const [finalWpm, setFinalWpm]       = useState(0);
  const [xpAwarded, setXpAwarded]     = useState<number | null>(null);
  const [submitting, setSubmitting]   = useState(false);

  // Refs for sample-accurate 60fps engine
  const canvasRef       = useRef<HTMLCanvasElement | null>(null);
  const mobileInputRef  = useRef<HTMLInputElement | null>(null);
  const engineRef       = useRef<CadenceAudioEngine | null>(null);
  const notesRef        = useRef<BeatNote[]>([]);
  const nextNoteIdxRef  = useRef<number>(0);
  const totalDurSecRef  = useRef<number>(30);
  const activeSpanRef   = useRef<number>(20);
  const scoreRef        = useRef<number>(0);
  const comboRef        = useRef<number>(0);
  const maxComboRef     = useRef<number>(0);
  const countsRef       = useRef({ perfect: 0, great: 0, good: 0, miss: 0 });
  const offsetSumRef    = useRef<number>(0);
  const offsetCountRef  = useRef<number>(0);
  const ripplesRef      = useRef<RippleFx[]>([]);
  const judgesRef       = useRef<FloatingJudge[]>([]);
  const finishedRef     = useRef<boolean>(false);

  const track   = CADENCE_TRACKS[trackId];
  const diffCfg = CADENCE_DIFFICULTIES[difficulty];

  useEffect(() => {
    engineRef.current?.setMuted(muted);
  }, [muted]);

  useEffect(() => {
    return () => {
      engineRef.current?.stop();
    };
  }, []);

  const finishSong = useCallback(async () => {
    if (finishedRef.current) return;
    finishedRef.current = true;

    engineRef.current?.stop();
    setPhase('debrief');

    const c = countsRef.current;
    const total = Math.max(1, c.perfect + c.great + c.good + c.miss);
    const hits  = c.perfect + c.great + c.good;
    const acc   = Math.round((hits / total) * 1000) / 10;
    const rhythmScore = Math.round(((c.perfect * 1.0 + c.great * 0.78 + c.good * 0.5) / total) * 1000) / 10;
    const avgOff = offsetCountRef.current > 0 ? Math.round(offsetSumRef.current / offsetCountRef.current) : 0;
    // Measure WPM over actual active note span (excludes 4-beat lead-in & outro silence)
    const durMin = Math.max(0.1, activeSpanRef.current / 60);
    const wpm    = Math.min(260, Math.round((hits / 5) / durMin));

    setCounts({ ...c });
    setAvgOffsetMs(avgOff);
    setFinalWpm(wpm);
    setProgressPct(100);

    const rank = computeCadenceRank(rhythmScore, acc);

    saveLocalArcadeBest(
      'cadence',
      {
        score:        Math.round(scoreRef.current),
        rank,
        stageReached: 3,
        completed:    true,
        wpm,
        maxCombo:     maxComboRef.current,
      },
      user?.id,
    );

    if (token) {
      setSubmitting(true);
      try {
        const res = await arcadeApi.submitRun(
          {
            gameId:       'cadence',
            difficulty,
            score:        Math.round(scoreRef.current),
            rank,
            stageReached: 3,
            completed:    true,
            wpm,
            accuracy:     acc,
            maxCombo:     maxComboRef.current,
            metadata:     {
              track:        trackId,
              bpm:          track.bpm,
              rhythmScore,
              avgOffsetMs:  avgOff,
              perfectHits:  c.perfect,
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
  }, [difficulty, token, track.bpm, trackId, user?.id]);

  const startTrack = useCallback(() => {
    engineRef.current?.stop();

    const engine = new CadenceAudioEngine(trackId, muted);
    engineRef.current = engine;

    const beatSec = engine.getBeatDurationSec();
    const words   = generateCadenceSequence(difficulty, diffCfg.wordCount);

    const built: BeatNote[] = [];
    let cursorBeat = 4.0;
    let idCounter  = 1;

    words.forEach((word, wIdx) => {
      const act: 1 | 2 | 3 =
        wIdx < words.length * 0.33 ? 1 : wIdx < words.length * 0.72 ? 2 : 3;
      const wordStartSec = cursorBeat * beatSec;

      for (let cIdx = 0; cIdx < word.length; cIdx++) {
        built.push({
          id:           idCounter++,
          char:         word[cIdx],
          wordIdx:      wIdx,
          word,
          wordStartSec,
          charInWord:   cIdx,
          targetSec:    cursorBeat * beatSec,
          act,
          state:        'pending',
        });
        cursorBeat += diffCfg.charStepBeats;
      }
      cursorBeat += diffCfg.wordGapBeats;
    });

    const firstNoteSec = built[0]?.targetSec ?? 0;
    const lastNoteSec  = built[built.length - 1]?.targetSec ?? 10;

    notesRef.current       = built;
    nextNoteIdxRef.current = 0;
    activeSpanRef.current  = Math.max(5, lastNoteSec - firstNoteSec);
    totalDurSecRef.current = (cursorBeat + 2) * beatSec;
    scoreRef.current       = 0;
    comboRef.current       = 0;
    maxComboRef.current    = 0;
    countsRef.current      = { perfect: 0, great: 0, good: 0, miss: 0 };
    offsetSumRef.current   = 0;
    offsetCountRef.current = 0;
    ripplesRef.current     = [];
    judgesRef.current      = [];
    finishedRef.current    = false;

    setScore(0);
    setCombo(0);
    setMaxCombo(0);
    setCurrentAct(1);
    setProgressPct(0);
    setCounts({ perfect: 0, great: 0, good: 0, miss: 0 });
    setAvgOffsetMs(0);
    setXpAwarded(null);

    engine.start();
    setPhase('playing');
    window.setTimeout(() => mobileInputRef.current?.focus(), 20);
  }, [diffCfg.charStepBeats, diffCfg.wordCount, diffCfg.wordGapBeats, difficulty, muted, trackId]);

  const registerJudgment = useCallback(
    (note: BeatNote, judgment: HitJudgment, offsetMs?: number, labelOverride?: string) => {
      note.state = judgment;
      note.offsetMs = offsetMs;

      const engine = engineRef.current;
      engine?.playHitFeedback(judgment);

      const canvas = canvasRef.current;
      const hitX   = canvas ? canvas.clientWidth * 0.2 : 160;
      const hitY   = canvas ? canvas.clientHeight * 0.52 : 150;

      if (judgment === 'miss') {
        countsRef.current.miss += 1;
        comboRef.current = 0;
        engine?.setCombo(0);
        setCombo(0);
        judgesRef.current.push({ text: labelOverride ?? 'MISS', color: '#f43f5e', y: hitY - 46, alpha: 1 });
        ripplesRef.current.push({ x: hitX, y: hitY, radius: 14, maxRadius: 48, alpha: 0.7, color: '#f43f5e' });
      } else {
        countsRef.current[judgment] += 1;
        comboRef.current += 1;
        if (comboRef.current > maxComboRef.current) {
          maxComboRef.current = comboRef.current;
          setMaxCombo(maxComboRef.current);
        }
        engine?.setCombo(comboRef.current);

        if (offsetMs !== undefined) {
          offsetSumRef.current += Math.abs(offsetMs);
          offsetCountRef.current += 1;
        }

        const basePts = judgment === 'perfect' ? 300 : judgment === 'great' ? 200 : 100;
        const comboMult = 1 + Math.min(3, Math.floor(comboRef.current / 10) * 0.25);
        scoreRef.current += Math.round(basePts * comboMult * diffCfg.scoreMultiplier);

        const color =
          judgment === 'perfect' ? '#34d399' : judgment === 'great' ? '#fbbf24' : '#a78bfa';
        const label =
          judgment === 'perfect' ? 'PERFECT' : judgment === 'great' ? 'GREAT' : 'GOOD';

        setScore(scoreRef.current);
        setCombo(comboRef.current);
        judgesRef.current.push({ text: label, color, y: hitY - 46, alpha: 1 });
        ripplesRef.current.push({
          x: hitX,
          y: hitY,
          radius: 16,
          maxRadius: judgment === 'perfect' ? 84 : 60,
          alpha: 0.9,
          color,
        });
      }

      setCounts({ ...countsRef.current });
    },
    [diffCfg.scoreMultiplier],
  );

  const handleCharHit = useCallback(
    (ch: string) => {
      const engine = engineRef.current;
      if (!engine) return;
      const nowSec = engine.getElapsedSec();
      const notes  = notesRef.current;
      const idx    = nextNoteIdxRef.current;
      const target = notes[idx];
      if (!target) return;

      const deltaMs = (nowSec - target.targetSec) * 1000;
      const absMs   = Math.abs(deltaMs);

      // Ignore accidental presses while note is still well before the active window
      if (deltaMs < -(diffCfg.goodWindowMs + 60)) {
        return;
      }

      if (ch.toLowerCase() === target.char.toLowerCase()) {
        let judgment: HitJudgment = 'miss';
        if (absMs <= diffCfg.perfectWindowMs) judgment = 'perfect';
        else if (absMs <= diffCfg.greatWindowMs) judgment = 'great';
        else if (absMs <= diffCfg.goodWindowMs) judgment = 'good';
        else judgment = 'miss';

        registerJudgment(target, judgment, deltaMs, judgment === 'miss' ? 'EARLY' : undefined);
        nextNoteIdxRef.current = idx + 1;
      } else if (absMs <= diffCfg.goodWindowMs) {
        // Wrong key inside active window marks this note missed & advances once (never double-counted)
        registerJudgment(target, 'miss', deltaMs, 'WRONG KEY');
        nextNoteIdxRef.current = idx + 1;
      } else {
        // Wrong key outside active window only breaks combo + flashes feedback (no phantom note count)
        comboRef.current = 0;
        engine.setCombo(0);
        setCombo(0);
        engine.playHitFeedback('miss');
        const canvas = canvasRef.current;
        const hitY = canvas ? canvas.clientHeight * 0.52 : 150;
        judgesRef.current.push({ text: 'WRONG KEY', color: '#f43f5e', y: hitY - 46, alpha: 1 });
      }
    },
    [diffCfg.goodWindowMs, diffCfg.greatWindowMs, diffCfg.perfectWindowMs, registerJudgment],
  );

  // Keyboard listener locked to Web Audio clock
  useEffect(() => {
    if (phase !== 'playing') return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        engineRef.current?.stop();
        setPhase('setup');
        return;
      }
      if (e.repeat) return;
      if (e.key === 'Enter') {
        e.preventDefault();
        return;
      }
      if (e.key.length !== 1) return;
      e.preventDefault();
      handleCharHit(e.key);
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleCharHit, phase]);

  // 60fps Canvas Render & Note Auto-Miss Loop (delta-time scaled for 60/144/240Hz monitors)
  useEffect(() => {
    if (phase !== 'playing') return;
    let rafId = 0;
    let lastHudSync = 0;
    let lastFrameTs = performance.now();

    const render = (frameNow: number) => {
      const dtSec = Math.min(0.05, Math.max(0.001, (frameNow - lastFrameTs) / 1000));
      lastFrameTs = frameNow;

      const canvas = canvasRef.current;
      const engine = engineRef.current;
      if (!canvas || !engine) return;

      const dpr = window.devicePixelRatio || 1;
      const w   = canvas.clientWidth;
      const h   = canvas.clientHeight;
      if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
        canvas.width  = Math.floor(w * dpr);
        canvas.height = Math.floor(h * dpr);
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.save();
      ctx.scale(dpr, dpr);

      const elapsedSec = engine.getElapsedSec();
      const beatSec    = engine.getBeatDurationSec();
      const notes      = notesRef.current;

      // Auto-miss notes that drifted past the late window
      const lateSec = (diffCfg.goodWindowMs + 40) / 1000;
      while (
        nextNoteIdxRef.current < notes.length &&
        elapsedSec - notes[nextNoteIdxRef.current].targetSec > lateSec
      ) {
        registerJudgment(notes[nextNoteIdxRef.current], 'miss');
        nextNoteIdxRef.current += 1;
      }

      if (nextNoteIdxRef.current >= notes.length && elapsedSec > (notes[notes.length - 1]?.targetSec ?? 0) + 0.9) {
        ctx.restore();
        void finishSong();
        return;
      }

      if (frameNow - lastHudSync > 80) {
        lastHudSync = frameNow;
        const pct = Math.min(100, Math.round((elapsedSec / totalDurSecRef.current) * 100));
        setProgressPct(pct);
        const curNote = notes[nextNoteIdxRef.current];
        if (curNote) setCurrentAct(curNote.act);
      }

      // ── Background & Spectrum Visualizer ──
      ctx.fillStyle = '#090910';
      ctx.fillRect(0, 0, w, h);

      const bars = engine.getSpectrumBars(24);
      const barW = w / bars.length;
      for (let i = 0; i < bars.length; i++) {
        const barH = bars[i] * (h * 0.42);
        ctx.fillStyle = `${track.accent}22`;
        ctx.fillRect(i * barW + 2, h - barH, barW - 4, barH);
      }

      const beatPhase = (elapsedSec % beatSec) / beatSec;
      const pulse     = Math.pow(1 - beatPhase, 3);
      const hitX      = w * 0.2;
      const trackY    = h * 0.52;

      // Horizontal highway lane
      ctx.fillStyle = 'rgba(255,255,255,0.03)';
      ctx.fillRect(0, trackY - 38, w, 76);
      ctx.strokeStyle = 'rgba(255,255,255,0.09)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, trackY - 38);
      ctx.lineTo(w, trackY - 38);
      ctx.moveTo(0, trackY + 38);
      ctx.lineTo(w, trackY + 38);
      ctx.stroke();

      // Beat grid ticks
      const pxPerSec = Math.max(260, w * 0.34);
      const firstBeat = Math.floor(elapsedSec / beatSec);
      for (let b = firstBeat; b <= firstBeat + 14; b++) {
        const bx = hitX + (b * beatSec - elapsedSec) * pxPerSec;
        if (bx < 0 || bx > w) continue;
        const isBar = b % 4 === 0;
        ctx.strokeStyle = isBar ? `${track.accent}44` : 'rgba(255,255,255,0.08)';
        ctx.lineWidth = isBar ? 2 : 1;
        ctx.beginPath();
        ctx.moveTo(bx, trackY - 38);
        ctx.lineTo(bx, trackY + 38);
        ctx.stroke();
      }

      // Judgment target zone ring
      ctx.save();
      ctx.strokeStyle = track.accent;
      ctx.lineWidth = 2.5;
      ctx.shadowColor = track.accent;
      ctx.shadowBlur = 14 + pulse * 14;
      ctx.beginPath();
      ctx.arc(hitX, trackY, 24 + pulse * 4, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      const lookBehindSec = 0.6;
      const lookAheadSec  = (w - hitX) / pxPerSec + 0.5;
      const visibleNotes  = notes.filter(
        (n) => n.targetSec >= elapsedSec - lookBehindSec && n.targetSec <= elapsedSec + lookAheadSec,
      );

      // Group visible notes by wordIdx (banner anchored to immutable wordStartSec so it never jumps!)
      const wordGroups = new Map<number, BeatNote[]>();
      for (const n of visibleNotes) {
        const list = wordGroups.get(n.wordIdx) ?? [];
        list.push(n);
        wordGroups.set(n.wordIdx, list);
      }

      wordGroups.forEach((group) => {
        if (group.length === 0) return;
        const firstX  = hitX + (group[0].targetSec - elapsedSec) * pxPerSec;
        const lastX   = hitX + (group[group.length - 1].targetSec - elapsedSec) * pxPerSec;
        const anchorX = hitX + (group[0].wordStartSec - elapsedSec) * pxPerSec;

        ctx.strokeStyle = `${track.accent}55`;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(firstX, trackY);
        ctx.lineTo(lastX, trackY);
        ctx.stroke();

        ctx.font = '600 11px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.fillStyle = 'rgba(226,232,240,0.75)';
        ctx.textAlign = 'left';
        ctx.fillText(group[0].word.toUpperCase(), Math.max(12, anchorX - 14), trackY - 48);
      });

      const activeId = notes[nextNoteIdxRef.current]?.id;
      for (const n of visibleNotes) {
        const x = hitX + (n.targetSec - elapsedSec) * pxPerSec;
        const isNext = n.id === activeId;

        let fill = '#181826';
        let stroke = isNext ? '#ffffff' : track.accent;
        let textCol = '#f8fafc';
        let radius = isNext ? 21 : 17;

        if (n.state === 'perfect') {
          fill = 'rgba(16,185,129,0.28)';
          stroke = '#34d399';
          textCol = '#34d399';
          radius = 15;
        } else if (n.state === 'great') {
          fill = 'rgba(245,158,11,0.25)';
          stroke = '#fbbf24';
          textCol = '#fbbf24';
          radius = 15;
        } else if (n.state === 'good') {
          fill = 'rgba(167,139,250,0.25)';
          stroke = '#a78bfa';
          textCol = '#a78bfa';
          radius = 15;
        } else if (n.state === 'miss') {
          fill = 'rgba(244,63,94,0.22)';
          stroke = '#f43f5e';
          textCol = '#f43f5e';
          radius = 14;
        }

        ctx.save();
        if (isNext) {
          ctx.shadowColor = track.accent;
          ctx.shadowBlur = 18;
        }
        ctx.fillStyle = fill;
        ctx.strokeStyle = stroke;
        ctx.lineWidth = isNext ? 3 : 2;
        ctx.beginPath();
        ctx.arc(x, trackY, radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.font = `700 ${isNext ? 17 : 14}px ui-monospace, SFMono-Regular, Menlo, monospace`;
        ctx.fillStyle = textCol;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(n.char, x, trackY + 1);
        ctx.restore();
      }

      // Delta-time scaled shockwave ripples
      const rippleLerp  = 1 - Math.pow(0.78, dtSec * 60);
      const rippleDecay = Math.pow(0.86, dtSec * 60);
      ripplesRef.current = ripplesRef.current.filter((r) => r.alpha > 0.03);
      for (const r of ripplesRef.current) {
        r.radius += (r.maxRadius - r.radius) * rippleLerp;
        r.alpha *= rippleDecay;
        ctx.save();
        ctx.strokeStyle = r.color;
        ctx.globalAlpha = r.alpha;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(r.x, r.y, r.radius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // Delta-time scaled floating judgments
      const judgeDecay = Math.pow(0.93, dtSec * 60);
      judgesRef.current = judgesRef.current.filter((j) => j.alpha > 0.04);
      for (const j of judgesRef.current) {
        j.y -= 66 * dtSec;
        j.alpha *= judgeDecay;
        ctx.save();
        ctx.globalAlpha = j.alpha;
        ctx.font = '800 14px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.fillStyle = j.color;
        ctx.textAlign = 'center';
        ctx.fillText(j.text, hitX, j.y);
        ctx.restore();
      }

      const firstNoteSec = notes[0]?.targetSec ?? 0;
      if (elapsedSec < firstNoteSec - 0.35) {
        const beatsLeft = Math.ceil((firstNoteSec - elapsedSec) / beatSec);
        ctx.font = '800 28px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.fillStyle = track.accent;
        ctx.textAlign = 'center';
        ctx.fillText(beatsLeft > 0 ? `READY · ${beatsLeft}` : 'GO!', w * 0.5, h * 0.22);
      }

      ctx.restore();
      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);
    return () => window.cancelAnimationFrame(rafId);
  }, [diffCfg.goodWindowMs, finishSong, phase, registerJudgment, track.accent]);

  const rawJudged   = counts.perfect + counts.great + counts.good + counts.miss;
  const hitTotal    = counts.perfect + counts.great + counts.good;
  const accuracyPct = rawJudged > 0 ? Math.round((hitTotal / rawJudged) * 1000) / 10 : 100;
  const rhythmPct   = rawJudged > 0
    ? Math.round(((counts.perfect + counts.great * 0.78 + counts.good * 0.5) / rawJudged) * 1000) / 10
    : 100;
  const finalRank   = computeCadenceRank(rhythmPct, accuracyPct);
  const activeLayer = combo >= 50 ? 4 : combo >= 25 ? 3 : combo >= 10 ? 2 : 1;

  // ── SETUP SCREEN ──────────────────────────────────────────────────────────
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
                <Music size={18} className="text-violet-light" />
                <h1 className="font-mono text-xl font-bold text-correct tracking-tight">CADENCE</h1>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-violet/20 text-violet-light border border-violet/30 font-semibold">
                  WEB AUDIO RHYTHM
                </span>
              </div>
              <p className="text-xs font-mono text-muted mt-0.5">
                Type every character right on the beat. Build combos to layer drums, arpeggios, and harmonic synths live.
              </p>
            </div>
          </div>

          <button
            onClick={() => setMuted((m) => !m)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-surface-3
                       font-mono text-xs text-muted hover:text-correct transition-colors"
          >
            {muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
            {muted ? 'Muted' : 'Audio On'}
          </button>
        </div>

        {/* Track Picker */}
        <section className="rounded-2xl border border-surface-3 bg-surface-1 p-5 space-y-3">
          <h2 className="font-mono text-xs uppercase tracking-wider text-violet-light font-semibold">
            1. Select Synth Track (Tempo &amp; Soundscape)
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {(Object.keys(CADENCE_TRACKS) as CadenceTrackId[]).map((id) => {
              const t = CADENCE_TRACKS[id];
              const active = trackId === id;
              return (
                <button
                  key={id}
                  onClick={() => setTrackId(id)}
                  className={`text-left p-4 rounded-xl border font-mono transition-all ${
                    active
                      ? 'bg-surface border-violet/60 shadow-[0_0_20px_-6px_rgba(139,92,246,0.5)]'
                      : 'bg-surface/40 border-surface-3 hover:border-surface-3/80'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-correct">{t.name}</span>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-surface-2 text-correct border border-surface-3">
                      {t.bpm} BPM
                    </span>
                  </div>
                  <p className="text-[11px] text-muted mt-1.5">{t.subtitle}</p>
                </button>
              );
            })}
          </div>
        </section>

        {/* Difficulty Picker */}
        <section className="rounded-2xl border border-surface-3 bg-surface-1 p-5 space-y-3">
          <h2 className="font-mono text-xs uppercase tracking-wider text-violet-light font-semibold">
            2. Beat Precision (Difficulty)
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {(Object.keys(CADENCE_DIFFICULTIES) as CadenceDifficultyId[]).map((id) => {
              const cfg = CADENCE_DIFFICULTIES[id];
              const active = difficulty === id;
              return (
                <button
                  key={id}
                  onClick={() => setDifficulty(id)}
                  className={`text-left p-4 rounded-xl border font-mono transition-all ${
                    active
                      ? 'bg-surface border-emerald-500/50 shadow-[0_0_20px_-6px_rgba(16,185,129,0.45)]'
                      : 'bg-surface/40 border-surface-3 hover:border-surface-3/80'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-correct">{cfg.label}</span>
                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-surface-2 text-correct border border-surface-3">
                      {cfg.scoreMultiplier}x
                    </span>
                  </div>
                  <p className="text-[11px] text-muted mt-1.5 leading-relaxed">{cfg.description}</p>
                  <div className="text-[10px] text-untyped mt-2">
                    Perfect ±{cfg.perfectWindowMs}ms · {cfg.wordCount} words
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Adaptive Layer Preview */}
        <section className="rounded-2xl border border-surface-3 bg-surface-1 p-5">
          <div className="flex items-center gap-2 font-mono text-xs text-violet-light font-semibold mb-3">
            <Sparkles size={14} /> ADAPTIVE 4-LAYER SOUND ENGINE
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 font-mono text-xs">
            {[
              { layer: 'Layer 1', req: '0x Combo',  desc: 'Sub Kick + Synth Bass' },
              { layer: 'Layer 2', req: '10x Combo', desc: '+ Crisp Snare & Hi-Hats' },
              { layer: 'Layer 3', req: '25x Combo', desc: '+ Melodic Arpeggiator' },
              { layer: 'Layer 4', req: '50x Combo', desc: '+ Full Harmonic Pad' },
            ].map((l) => (
              <div key={l.layer} className="p-3 rounded-xl bg-surface/60 border border-surface-3">
                <div className="flex items-center justify-between text-[10px]">
                  <span className="text-violet-light font-bold">{l.layer}</span>
                  <span className="text-muted">{l.req}</span>
                </div>
                <div className="text-[11px] text-correct mt-1">{l.desc}</div>
              </div>
            ))}
          </div>
        </section>

        <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
          <div className="text-xs font-mono text-muted">
            Headphones recommended. Press each character as its orb enters the glowing pulse ring.
          </div>
          <button
            onClick={startTrack}
            className="flex items-center gap-2 px-6 py-3 rounded-xl font-mono text-sm font-bold
                       bg-violet text-white hover:bg-violet-light
                       shadow-[0_0_24px_-4px_rgba(139,92,246,0.75)] transition-all"
          >
            <Activity size={16} />
            DROP THE BEAT
            <ChevronRight size={16} />
          </button>
        </div>
      </div>
    );
  }

  // ── DEBRIEF SCREEN ────────────────────────────────────────────────────────
  if (phase === 'debrief') {
    return (
      <div className="max-w-4xl mx-auto px-4 py-8 space-y-6 font-mono">
        <div className="rounded-2xl border border-violet/40 bg-violet/10 p-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="text-xs uppercase tracking-widest text-violet-light font-bold">
                TRACK COMPLETE · {track.name} ({track.bpm} BPM)
              </div>
              <h2 className="text-2xl font-bold text-correct mt-1">Rhythm Debrief</h2>
              <p className="text-xs text-muted mt-0.5">
                Difficulty: {diffCfg.label} ({diffCfg.scoreMultiplier}x) · Avg Beat Offset: ±{avgOffsetMs}ms
              </p>
            </div>

            <div className="text-right">
              <div className="text-[10px] uppercase text-muted">Grade</div>
              <div
                className={`text-4xl font-black ${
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
              { label: 'Score',       value: score.toLocaleString(), accent: 'text-violet-light' },
              { label: 'Rhythm Sync', value: `${rhythmPct}%`,        accent: 'text-emerald-600 dark:text-emerald-400' },
              { label: 'Accuracy',    value: `${accuracyPct}%`,      accent: 'text-correct' },
              { label: 'Max Combo',   value: `${maxCombo}x`,         accent: 'text-amber-600 dark:text-amber-400' },
              { label: 'Flow Speed',  value: `${finalWpm} WPM`,      accent: 'text-correct' },
            ].map((s) => (
              <div key={s.label} className="rounded-xl bg-surface/90 border border-surface-3 p-3">
                <div className="text-[10px] uppercase text-muted">{s.label}</div>
                <div className={`text-lg font-bold mt-0.5 ${s.accent}`}>{s.value}</div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-4 gap-2.5 mt-4">
            {[
              { label: 'PERFECT', val: counts.perfect, col: 'text-emerald-600 dark:text-emerald-400' },
              { label: 'GREAT',   val: counts.great,   col: 'text-amber-600 dark:text-amber-400' },
              { label: 'GOOD',    val: counts.good,    col: 'text-violet-light' },
              { label: 'MISS',    val: counts.miss,    col: 'text-rose-600 dark:text-rose-400' },
            ].map((j) => (
              <div key={j.label} className="rounded-lg bg-surface/80 border border-surface-3 p-2.5 text-center">
                <div className={`text-[10px] font-bold ${j.col}`}>{j.label}</div>
                <div className="text-base font-bold text-correct mt-0.5">{j.val}</div>
              </div>
            ))}
          </div>

          {xpAwarded !== null && (
            <div className="mt-4 inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-violet/15 border border-violet/30 text-xs text-violet-light">
              <Trophy size={14} /> +{xpAwarded} Keystra XP saved to your profile
            </div>
          )}
          {submitting && <div className="mt-4 text-xs text-muted">Syncing track score…</div>}
          {!token && (
            <div className="mt-4 text-xs text-muted">
              Personal best saved locally. <Link href="/login" className="text-violet-light underline">Sign in</Link> to earn XP and join Arcade Leaderboards.
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            onClick={startTrack}
            className="flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-bold
                       bg-violet text-white hover:bg-violet-light transition-colors"
          >
            <RotateCcw size={14} /> Replay Track
          </button>
          <button
            onClick={() => setPhase('setup')}
            className="px-4 py-2.5 rounded-xl text-xs border border-surface-3 text-correct hover:bg-surface-2 transition-colors"
          >
            Change Track / Difficulty
          </button>
          <Link
            href="/arcade"
            className="px-4 py-2.5 rounded-xl text-xs text-muted hover:text-correct transition-colors"
          >
            Back to Arcade
          </Link>
        </div>
      </div>
    );
  }

  // ── ACTIVE RHYTHM HIGHWAY ─────────────────────────────────────────────────
  return (
    <div
      className="max-w-5xl mx-auto px-4 py-6 space-y-4 font-mono"
      onClick={() => mobileInputRef.current?.focus()}
    >
      {/* Hidden input enables mobile/touch virtual keyboards cleanly */}
      <input
        ref={mobileInputRef}
        type="text"
        aria-label="Cadence rhythm input"
        className="sr-only"
        autoCapitalize="off"
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        onChange={(e) => {
          const val = e.target.value;
          e.target.value = '';
          if (phase !== 'playing' || !val) return;
          for (const ch of val) handleCharHit(ch);
        }}
      />

      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="px-2.5 py-1 rounded-lg text-xs font-bold border border-violet/40 bg-violet/15 text-violet-light">
            {ACT_LABELS[currentAct]}
          </span>
          <span className="text-xs text-muted">
            {track.name} · {track.bpm} BPM · {diffCfg.label}
          </span>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setMuted((m) => !m);
              e.currentTarget.blur();
            }}
            className="p-2 rounded-lg border border-surface-3 text-muted hover:text-correct"
            title="Toggle Music"
          >
            {muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              e.currentTarget.blur();
              engineRef.current?.stop();
              setPhase('setup');
            }}
            className="px-3 py-1.5 rounded-lg border border-surface-3 text-muted hover:text-rose-600 dark:hover:text-rose-400 transition-colors"
          >
            Esc · Stop
          </button>
        </div>
      </div>

      {/* Live Stats + Adaptive Layer Indicator */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="rounded-xl border border-surface-3 bg-surface-1 p-3">
          <div className="text-[10px] uppercase text-muted">Score</div>
          <div className="text-xl font-bold text-violet-light">{score.toLocaleString()}</div>
        </div>
        <div className="rounded-xl border border-surface-3 bg-surface-1 p-3">
          <div className="text-[10px] uppercase text-muted">Combo</div>
          <div className="text-xl font-bold text-amber-600 dark:text-amber-400">{combo}x</div>
        </div>
        <div className="rounded-xl border border-surface-3 bg-surface-1 p-3">
          <div className="text-[10px] uppercase text-muted">Rhythm Sync</div>
          <div className="text-xl font-bold text-emerald-600 dark:text-emerald-400">
            {rawJudged > 0 ? `${rhythmPct}%` : '—'}
          </div>
        </div>
        <div className="rounded-xl border border-surface-3 bg-surface-1 p-3">
          <div className="text-[10px] uppercase text-muted">Audio Layers</div>
          <div className="flex items-center gap-1.5 mt-1.5">
            {[1, 2, 3, 4].map((lvl) => (
              <span
                key={lvl}
                className={`h-2.5 flex-1 rounded-full transition-all ${
                  lvl <= activeLayer ? 'bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.7)]' : 'bg-surface-3'
                }`}
              />
            ))}
          </div>
        </div>
      </div>

      {/* Song Progress Bar */}
      <div className="h-1.5 rounded-full bg-surface-3 overflow-hidden">
        <div
          className="h-full transition-all duration-150"
          style={{ width: `${progressPct}%`, backgroundColor: track.accent }}
        />
      </div>

      {/* 60fps HTML5 Canvas Highway */}
      <div className="rounded-2xl border border-surface-3 overflow-hidden shadow-xl bg-[#090910]">
        <canvas
          ref={canvasRef}
          className="w-full h-[320px] sm:h-[360px] block"
        />
      </div>

      <div className="flex flex-wrap items-center justify-between text-[11px] text-untyped px-1">
        <span>Hit each letter as it crosses the glowing pulse ring (tap highway on touch devices).</span>
        <span>
          PERFECT {counts.perfect} · GREAT {counts.great} · GOOD {counts.good} · MISS {counts.miss}
        </span>
      </div>
    </div>
  );
}
