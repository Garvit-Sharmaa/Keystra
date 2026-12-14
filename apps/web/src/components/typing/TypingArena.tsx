'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Volume2, VolumeX } from 'lucide-react';
import { useTypingStore, selectStatus, selectWords, selectLiveStats,
         selectConfig, selectSessionKey } from '@/store/typingStore';
import { useSettingsStore, type SoundPack } from '@/store/settingsStore';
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

const SOUND_ORDER: SoundPack[] = ['off', 'thock', 'clicky', 'soft'];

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

type PracticeTab = 'time' | 'words' | 'quote' | 'code' | 'daily' | 'custom';

const ConfigBar = React.memo(function ConfigBar({
  activeTab,
  onTabChange,
  onDurationChange,
  onWordCountChange,
  onTogglePunct,
  onToggleNumbers,
}: {
  activeTab:         PracticeTab;
  onTabChange:       (tab: PracticeTab) => void;
  onDurationChange:  (s: number)        => void;
  onWordCountChange: (n: number)        => void;
  onTogglePunct:     ()                 => void;
  onToggleNumbers:   ()                 => void;
}) {
  const config       = useTypingStore(selectConfig);
  const status       = useTypingStore(selectStatus);
  const soundPack    = useSettingsStore((s) => s.soundPack);
  const setSoundPack = useSettingsStore((s) => s.setSoundPack);
  const disabled     = status !== 'idle';

  const cycleSound = (e: React.MouseEvent<HTMLButtonElement>) => {
    const idx = SOUND_ORDER.indexOf(soundPack);
    setSoundPack(SOUND_ORDER[(idx + 1) % SOUND_ORDER.length]!);
    e.currentTarget.blur();
    document.getElementById('typing-input-capture')?.focus();
  };

  return (
    <div className="flex flex-wrap items-center justify-center gap-1.5 text-xs font-mono select-none">
      {/* Mode tabs */}
      {(['time', 'words', 'quote', 'code', 'daily', 'custom'] as const).map((m) => (
        <button
          key={m}
          id={`mode-${m}`}
          onClick={() => !disabled && onTabChange(m)}
          className={`px-2.5 py-1.5 rounded-lg transition-all duration-150 ${
            activeTab === m
              ? 'bg-violet/20 text-violet-light border border-violet/30'
              : 'text-untyped hover:text-muted border border-transparent'
          } ${disabled ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'}`}
        >
          {m}
        </button>
      ))}

      {(activeTab === 'time' || activeTab === 'words') && (
        <>
          <div className="w-px h-4 bg-surface-3 mx-1" />
          <button
            type="button"
            onClick={() => !disabled && onTogglePunct()}
            className={`px-2 py-1.5 rounded-lg border transition-all duration-150 ${
              config.punctuation
                ? 'bg-violet/15 text-violet-light border-violet/30'
                : 'text-untyped hover:text-muted border-transparent'
            } ${disabled ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'}`}
            title="Toggle punctuation"
          >
            @ punct
          </button>
          <button
            type="button"
            onClick={() => !disabled && onToggleNumbers()}
            className={`px-2 py-1.5 rounded-lg border transition-all duration-150 ${
              config.numbers
                ? 'bg-violet/15 text-violet-light border-violet/30'
                : 'text-untyped hover:text-muted border-transparent'
            } ${disabled ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'}`}
            title="Toggle numbers"
          >
            # nums
          </button>
          <div className="w-px h-4 bg-surface-3 mx-1" />
        </>
      )}

      {activeTab === 'time' &&
        TIME_MODE_OPTIONS.map((s) => (
          <button
            key={s}
            id={`duration-${s}`}
            onClick={() => !disabled && onDurationChange(s)}
            className={`px-2.5 py-1.5 rounded-lg transition-all duration-150 ${
              config.duration === s
                ? 'bg-violet/20 text-violet-light border border-violet/30'
                : 'text-untyped hover:text-muted border border-transparent'
            } ${disabled ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'}`}
          >
            {s}
          </button>
        ))}

      {activeTab === 'words' &&
        WORDS_MODE_OPTIONS.map((n) => (
          <button
            key={n}
            id={`wordcount-${n}`}
            onClick={() => !disabled && onWordCountChange(n)}
            className={`px-2.5 py-1.5 rounded-lg transition-all duration-150 ${
              config.wordCount === n
                ? 'bg-violet/20 text-violet-light border border-violet/30'
                : 'text-untyped hover:text-muted border border-transparent'
            } ${disabled ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'}`}
          >
            {n}
          </button>
        ))}

      <div className="w-px h-4 bg-surface-3 mx-1" />
      <button
        type="button"
        onClick={cycleSound}
        className="flex items-center gap-1 px-2 py-1.5 rounded-lg border border-transparent
                   text-untyped hover:text-violet-light hover:border-surface-3 transition-colors"
        title={`Switch sound: ${soundPack} (click to cycle)`}
      >
        {soundPack === 'off' ? <VolumeX size={13} /> : <Volume2 size={13} className="text-violet-light" />}
        <span>{soundPack}</span>
      </button>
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
  const status      = useTypingStore(selectStatus);
  const words       = useTypingStore(selectWords);
  const sessionKey  = useTypingStore(selectSessionKey);
  const config      = useTypingStore(selectConfig);
  const setConfig   = useTypingStore((s) => s.setConfig);
  const initSession = useTypingStore((s) => s.initSession);
  const tokens      = useUserStore(selectTokens);
  // Only render lesson chrome when a valid lesson is actually active (not a stale hard-refreshed forge drill)
  const isLesson    = Boolean(
    lessonId && (
      (!lessonId.startsWith('forge-') && Boolean(tokens?.accessToken)) ||
      (config.lessonId === lessonId && words.length > 0)
    ),
  );

  // If navigating to Free Practice (/practice with no lessonId), clear any leftover lessonId/allowedKeys BEFORE engine init
  useEffect(() => {
    const live = useTypingStore.getState();
    if (!lessonId && live.config.lessonId) {
      live.setConfig({
        mode:         'time',
        duration:     60,
        wordCount:    50,
        practiceKind: 'standard',
        lessonId:     undefined,
        allowedKeys:  undefined,
      });
    }
  }, [lessonId]);

  const [isRegenerating, setIsRegenerating] = useState(false);
  const [isInputFocused, setIsInputFocused] = useState(true);
  const [showCustomBox,  setShowCustomBox]  = useState(false);
  const [customDraft,    setCustomDraft]    = useState('');

  const caretStyle       = useSettingsStore((s) => s.caretStyle);
  const fontSize         = useSettingsStore((s) => s.fontSize);
  const showLiveWpm      = useSettingsStore((s) => s.showLiveWpm);
  const showLiveKeyboard = useSettingsStore((s) => s.showLiveKeyboard);

  // Register typing engine BEFORE session submit so mount reset clears stale guest results first
  const {
    charRefs, wordRefs, caretRef, wrapperRef, inputRef,
    handleWrapperClick, handleKeyDown, handleTextInput, startNewSession,
  } = useTypingEngine();

  useSessionSubmit();
  useKeyboardBridge();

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

  // Tab key = restart when focused on typing input, body, or anywhere on ResultsPanel
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return;
      const liveStatus = useTypingStore.getState().status;
      const active = document.activeElement as HTMLElement | null;
      const isInteractiveOutsideArena =
        liveStatus !== 'finished' &&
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

  const activeTab: PracticeTab =
    config.practiceKind === 'quote'  ? 'quote'  :
    config.practiceKind === 'code'   ? 'code'   :
    config.practiceKind === 'daily'  ? 'daily'  :
    config.practiceKind === 'custom' ? 'custom' :
    config.mode === 'words'          ? 'words'  : 'time';

  const handleTabChange = useCallback((tab: PracticeTab) => {
    if (tab === 'custom') {
      setShowCustomBox(true);
      return;
    }
    setShowCustomBox(false);
    if (tab === 'time') {
      setConfig({ mode: 'time', duration: config.duration || 60, practiceKind: 'standard', lessonId: undefined });
    } else if (tab === 'words') {
      setConfig({ mode: 'words', duration: 0, practiceKind: 'standard', lessonId: undefined });
    } else if (tab === 'quote') {
      setConfig({ mode: 'quote', duration: 0, practiceKind: 'quote', lessonId: undefined });
    } else if (tab === 'code') {
      setConfig({ mode: 'quote', duration: 0, practiceKind: 'code', lessonId: undefined });
    } else if (tab === 'daily') {
      setConfig({ mode: 'words', duration: 0, practiceKind: 'daily', lessonId: undefined });
    }
    startNewSession();
  }, [config.duration, setConfig, startNewSession]);

  const handleApplyCustomText = useCallback(() => {
    const tokensList = customDraft.trim().split(/\s+/).filter(Boolean).slice(0, 300);
    if (tokensList.length < 3) return;
    initSession(
      {
        mode: 'words',
        duration: 0,
        wordCount: tokensList.length,
        language: 'english',
        practiceKind: 'custom',
        lessonId: undefined,
      },
      tokensList,
    );
    setShowCustomBox(false);
  }, [customDraft, initSession]);

  const handleDurationChange = useCallback((duration: number) => {
    setConfig({ mode: 'time', duration, practiceKind: 'standard', lessonId: undefined });
    startNewSession();
  }, [setConfig, startNewSession]);

  const handleWordCountChange = useCallback((wordCount: number) => {
    setConfig({ mode: 'words', wordCount, practiceKind: 'standard', lessonId: undefined });
    startNewSession();
  }, [setConfig, startNewSession]);

  const handleTogglePunct = useCallback(() => {
    setConfig({ punctuation: !useTypingStore.getState().config.punctuation, lessonId: undefined });
    startNewSession();
  }, [setConfig, startNewSession]);

  const handleToggleNumbers = useCallback(() => {
    setConfig({ numbers: !useTypingStore.getState().config.numbers, lessonId: undefined });
    startNewSession();
  }, [setConfig, startNewSession]);

  const handlePracticeMissedWords = useCallback((missed: string[]) => {
    if (!missed.length) return;
    const repeated: string[] = [];
    while (repeated.length < Math.max(15, missed.length * 3)) {
      repeated.push(missed[repeated.length % missed.length]!);
    }
    initSession(
      {
        mode: 'words',
        duration: 0,
        wordCount: repeated.length,
        language: 'english',
        practiceKind: 'custom',
        lessonId: undefined,
      },
      repeated,
    );
  }, [initSession]);

  return (
    <div
      id="typing-arena"
      className="relative flex flex-col items-center gap-6 w-full max-w-3xl mx-auto px-4 py-6"
    >
      {isLesson ? (
        <LessonBreadcrumb
          lessonId={lessonId!}
          isRegenerating={isRegenerating}
        />
      ) : (
        <ConfigBar
          activeTab={activeTab}
          onTabChange={handleTabChange}
          onDurationChange={handleDurationChange}
          onWordCountChange={handleWordCountChange}
          onTogglePunct={handleTogglePunct}
          onToggleNumbers={handleToggleNumbers}
        />
      )}

      {/* Inline custom text box */}
      {showCustomBox && !isLesson && (
        <div className="w-full bg-surface-1 border border-surface-3 rounded-xl p-4 flex flex-col gap-3 shadow-card">
          <textarea
            value={customDraft}
            onChange={(e) => setCustomDraft(e.target.value)}
            rows={3}
            placeholder="Paste or type at least 3 words to practice custom text…"
            className="w-full rounded-lg bg-surface border border-surface-3 p-2.5 text-sm font-mono text-correct focus:outline-none focus:border-violet"
          />
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCustomBox(false)}
              className="px-3 py-1.5 rounded-lg text-xs font-mono text-muted hover:text-correct"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={customDraft.trim().split(/\s+/).filter(Boolean).length < 3}
              onClick={handleApplyCustomText}
              className="px-4 py-1.5 rounded-lg bg-violet text-white text-xs font-mono font-semibold disabled:opacity-40"
            >
              Start Custom Drill
            </button>
          </div>
        </div>
      )}

      {/* Stats + Timer */}
      <div className="flex items-center justify-between w-full">
        {showLiveWpm ? <StatsBar /> : <div className="h-16" />}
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

      {/* Typing area — relative wrapper for caret positioning + focus-lost overlay */}
      <div className="relative w-full">
        <WordDisplay
          key={`${sessionKey}-${caretStyle}-${fontSize}`}
          words={words}
          charRefs={charRefs}
          wordRefs={wordRefs}
          caretRef={caretRef}
          wrapperRef={wrapperRef}
          onWrapperClick={handleWrapperClick}
          caretStyle={caretStyle}
          fontSize={fontSize}
        />

        {/* Focus-lost frosted overlay */}
        {!isInputFocused && status !== 'finished' && !showCustomBox && (
          <button
            type="button"
            onClick={handleWrapperClick}
            className="absolute inset-0 z-10 flex items-center justify-center rounded-xl
                       bg-surface/70 backdrop-blur-[2px] border border-surface-3/60
                       text-xs font-mono text-muted hover:text-correct transition-colors cursor-pointer"
          >
            Click here to focus &amp; resume typing
          </button>
        )}
      </div>

      {/* Results overlay — covers the full arena */}
      {status === 'finished' && (
        <ResultsPanel
          onRestart={handleRestart}
          onPracticeMissed={handlePracticeMissedWords}
        />
      )}

      {/* Hidden input (desktop + mobile/IME fallback) */}
      <InputCapture
        inputRef={inputRef as React.RefObject<HTMLInputElement>}
        onKeyDown={handleKeyDown}
        onTextInput={handleTextInput}
        onFocusChange={setIsInputFocused}
        disabled={status === 'finished' || showCustomBox}
      />

      {/* Visual Live Keyboard */}
      {showLiveKeyboard && (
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
      )}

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
