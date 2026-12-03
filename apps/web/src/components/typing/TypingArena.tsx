'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useTypingStore, selectStatus, selectWords, selectLiveStats,
         selectConfig, selectSessionKey } from '@/store/typingStore';
import { useTypingEngine } from '@/hooks/useTypingEngine';
import { useSessionSubmit } from '@/hooks/useSessionSubmit';
import { useKeyboardBridge } from '@/hooks/useKeyboardBridge';
import { useUserStore, selectTokens } from '@/store/userStore';
import { lessonsApi } from '@/lib/api';
import WordDisplay   from './WordDisplay';
import InputCapture  from './InputCapture';
import SessionTimer  from './SessionTimer';
import ResultsPanel  from './ResultsPanel';
import LiveKeyboard  from './LiveKeyboard';
import { TIME_MODE_OPTIONS, WORDS_MODE_OPTIONS } from '@keystra/shared';

const StatsBar = React.memo(function StatsBar() {
  const { wpm, accuracy } = useTypingStore(selectLiveStats);
  return (
    <div className="flex items-end justify-center gap-12 h-16">
      <div className="flex flex-col items-center">
        <span id="live-wpm" className="stat-value">{wpm}</span>
        <span className="stat-label">wpm</span>
      </div>
      <div className="flex flex-col items-center">
        <span id="live-accuracy" className="stat-value">{accuracy}<span className="text-xl">%</span></span>
        <span className="stat-label">acc</span>
      </div>
    </div>
  );
});

const ConfigBar = React.memo(function ConfigBar({
  onModeChange,
  onDurationChange,
  onWordCountChange,
}: {
  onModeChange:      (mode: 'time' | 'words') => void;
  onDurationChange:  (s: number)              => void;
  onWordCountChange: (n: number)              => void;
}) {
  const config   = useTypingStore(selectConfig);
  const status   = useTypingStore(selectStatus);
  const disabled = status !== 'idle';

  return (
    <div className="flex items-center justify-center gap-2 text-sm font-mono select-none">
      {/* Mode toggle */}
      {(['time', 'words'] as const).map((m) => (
        <button
          key={m}
          id={`mode-${m}`}
          onClick={() => !disabled && onModeChange(m)}
          className={`px-3 py-1.5 rounded-lg transition-all duration-150 ${
            config.mode === m
              ? 'bg-violet/20 text-violet-light border border-violet/30'
              : 'text-untyped hover:text-muted border border-transparent'
          } ${disabled ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'}`}
        >
          {m}
        </button>
      ))}

      <div className="w-px h-4 bg-surface-3 mx-1" />

      {/* Duration options (time mode) */}
      {config.mode === 'time' &&
        TIME_MODE_OPTIONS.map((s) => (
          <button
            key={s}
            id={`duration-${s}`}
            onClick={() => !disabled && onDurationChange(s)}
            className={`px-3 py-1.5 rounded-lg transition-all duration-150 ${
              config.duration === s
                ? 'bg-violet/20 text-violet-light border border-violet/30'
                : 'text-untyped hover:text-muted border border-transparent'
            } ${disabled ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'}`}
          >
            {s}
          </button>
        ))}

      {/* Word count options (words mode) */}
      {config.mode === 'words' &&
        WORDS_MODE_OPTIONS.map((n) => (
          <button
            key={n}
            id={`wordcount-${n}`}
            onClick={() => !disabled && onWordCountChange(n)}
            className={`px-3 py-1.5 rounded-lg transition-all duration-150 ${
              config.wordCount === n
                ? 'bg-violet/20 text-violet-light border border-violet/30'
                : 'text-untyped hover:text-muted border border-transparent'
            } ${disabled ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'}`}
          >
            {n}
          </button>
        ))}
    </div>
  );
});

const LessonBreadcrumb = React.memo(function LessonBreadcrumb({
  lessonId,
  isRegenerating,
}: {
  lessonId: string;
  isRegenerating: boolean;
}) {
  const router = useRouter();
  // Derive a human-readable label from the slug (e.g. 'lesson-01-home-core' → 'Home Core')
  const label = lessonId
    .replace(/^lesson-\d+-/, '')   // strip 'lesson-01-'
    .replace(/-/g, ' ')            // hyphens → spaces
    .replace(/\b\w/g, (c) => c.toUpperCase()); // title case

  return (
    <div className="flex items-center justify-between w-full">
      {/* Back link */}
      <button
        id="lesson-back-btn"
        onClick={() => router.push('/learn')}
        className="text-xs font-mono text-untyped hover:text-muted transition-colors
                   flex items-center gap-1.5"
      >
        ← Academy
      </button>

      {/* Lesson title */}
      <div className="flex items-center gap-2">
        <span className="text-[10px] font-mono text-violet-light bg-violet/10
                         border border-violet/20 px-2 py-0.5 rounded-full">
          lesson
        </span>
        <span className="text-sm font-mono text-correct font-semibold">{label}</span>
        {isRegenerating && (
          <span className="text-[10px] font-mono text-untyped animate-pulse">
            generating…
          </span>
        )}
      </div>

      {/* Spacer to balance the back btn */}
      <div className="w-16" />
    </div>
  );
});

export default function TypingArena({ lessonId }: { lessonId?: string }) {
  const isLesson    = Boolean(lessonId);
  const status      = useTypingStore(selectStatus);
  const words       = useTypingStore(selectWords);
  const sessionKey  = useTypingStore(selectSessionKey);
  const config      = useTypingStore(selectConfig);
  const setConfig   = useTypingStore((s) => s.setConfig);
  const initSession = useTypingStore((s) => s.initSession);
  const tokens      = useUserStore(selectTokens);

  // Tracks whether we are awaiting a lesson regeneration (Tab restart in lesson mode)
  const [isRegenerating, setIsRegenerating] = useState(false);

  useSessionSubmit();
  useKeyboardBridge();

  const {
    charRefs, wordRefs, caretRef, wrapperRef, inputRef,
    handleWrapperClick, handleKeyDown, startNewSession,
  } = useTypingEngine();

  const regenerateLesson = useCallback(async () => {
    // Forge drills are client-generated (not backend lesson slugs) — restart locally
    if (!lessonId || lessonId.startsWith('forge-') || !tokens?.accessToken) {
      startNewSession();
      return;
    }
    setIsRegenerating(true);
    try {
      const payload = await lessonsApi.generate(lessonId, tokens.accessToken);
      initSession(
        {
          mode:        'words',
          duration:    0,
          wordCount:   payload.wordCount,
          language:    'english',
          lessonId:    payload.lessonId,
          allowedKeys: payload.config.allowedKeys,
        },
        payload.words,
      );
    } catch (err) {
      console.error('[Academy] regenerateLesson failed:', err);
      startNewSession();
    } finally {
      setIsRegenerating(false);
    }
  }, [lessonId, tokens, initSession, startNewSession]);

  // Recover lesson words if user refreshed /practice?lessonId=lesson-... directly
  useEffect(() => {
    if (!lessonId || lessonId.startsWith('forge-') || !tokens?.accessToken) return;
    const liveConfig = useTypingStore.getState().config;
    const liveWords  = useTypingStore.getState().words;
    if (liveConfig.lessonId !== lessonId || liveWords.length === 0) {
      void regenerateLesson();
    }
  }, [lessonId, tokens?.accessToken, regenerateLesson]);

  const handleRestart = useCallback(() => {
    if (isLesson) {
      void regenerateLesson();
    } else {
      startNewSession();
    }
  }, [isLesson, regenerateLesson, startNewSession]);

  // Tab key = restart when focused on typing input or body (don't trap focus inside buttons/links)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return;
      const active = document.activeElement as HTMLElement | null;
      const isInteractiveOutsideArena =
        active &&
        active !== inputRef.current &&
        active !== document.body &&
        ['BUTTON', 'A', 'SELECT', 'TEXTAREA', 'INPUT'].includes(active.tagName);
      if (isInteractiveOutsideArena) return;
      e.preventDefault();
      handleRestart();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleRestart, inputRef]);

  const handleModeChange = useCallback((mode: 'time' | 'words') => {
    setConfig({ mode, lessonId: undefined });
    startNewSession();
  }, [setConfig, startNewSession]);

  const handleDurationChange = useCallback((duration: number) => {
    setConfig({ duration, lessonId: undefined });
    startNewSession();
  }, [setConfig, startNewSession]);

  const handleWordCountChange = useCallback((wordCount: number) => {
    setConfig({ wordCount, lessonId: undefined });
    startNewSession();
  }, [setConfig, startNewSession]);

  return (
    <div
      id="typing-arena"
      className="relative flex flex-col items-center gap-8 w-full max-w-3xl mx-auto px-4 py-8"
    >
      {/* Bug 2 — conditional header row */}
      {isLesson ? (
        // Lesson mode: breadcrumb with back link, no toggles
        <LessonBreadcrumb
          lessonId={lessonId!}
          isRegenerating={isRegenerating}
        />
      ) : (
        // Practice mode: standard config toggles
        <ConfigBar
          onModeChange={handleModeChange}
          onDurationChange={handleDurationChange}
          onWordCountChange={handleWordCountChange}
        />
      )}

      {/* Stats + Timer */}
      <div className="flex items-center justify-between w-full">
        <StatsBar />
        <div className="flex flex-col items-center">
          <SessionTimer />
          <span className="stat-label">
            {config.mode !== 'time'
              ? 'words'
              : status === 'running'
                ? 'remaining'
                : 'time'}
          </span>
        </div>
      </div>

      {/* Typing area — relative wrapper for caret positioning only */}
      <div className="relative w-full">
        {/* Word display + caret */}
        <WordDisplay
          key={sessionKey}
          words={words}
          charRefs={charRefs}
          wordRefs={wordRefs}
          caretRef={caretRef}
          wrapperRef={wrapperRef}
          onWrapperClick={handleWrapperClick}
        />
      </div>

      {/* Results overlay — covers the full arena */}
      {status === 'finished' && (
        <ResultsPanel onRestart={handleRestart} />
      )}

      {/* Hidden input */}
      <InputCapture
        inputRef={inputRef as React.RefObject<HTMLInputElement>}
        onKeyDown={handleKeyDown}
        disabled={status === 'finished'}
      />

      {/* Visual Live Keyboard: keeps arena height stable so ResultsPanel overlay never clips */}
      <div
        className={`w-full transition-opacity duration-300 ${
          status === 'finished'
            ? 'opacity-0 pointer-events-none select-none'
            : 'opacity-100'
        }`}
      >
        <LiveKeyboard
          mode={isLesson ? 'lesson' : 'practice'}
          allowedKeys={isLesson ? (config.allowedKeys ?? []) : []}
        />
      </div>

      {/* Footer hint */}
      <p className="text-untyped text-xs font-mono">
        {status === 'idle'     && 'start typing to begin · '}
        {status === 'finished' && 'press '}
        {status !== 'running'  && (
          <kbd className="bg-surface-2 border border-surface-3 px-1.5 py-0.5 rounded text-muted">
            tab
          </kbd>
        )}
        {status === 'idle'     && ' to restart'}
        {status === 'finished' && ' to restart'}
      </p>
    </div>
  );
}
