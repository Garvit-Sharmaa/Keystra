'use client';

import { useCallback, useEffect, useRef } from 'react';
import { useTypingStore } from '@/store/typingStore';
import { useSettingsStore } from '@/store/settingsStore';
import { useAnalyticsStore } from '@/store/analyticsStore';
import type { KeystrokeEvent } from '@keystra/shared';
import { ANTI_CHEAT } from '@keystra/shared';
import { dispatchKeyPressEvent, dispatchTargetChangeEvent } from '@/hooks/useKeyboardBridge';
import { playKeySound } from '@/lib/soundEngine';
import {
  pickRandomQuote,
  pickRandomCodeSnippet,
  getLocalDailyChallengeWords,
  applyPracticeModifiers,
} from '@/lib/practiceCorpus';

interface EngineState {
  wordIdx:   number;
  charIdx:   number;
  /** What the user has typed so far for the CURRENT word */
  input:     string;
  /** History of typed inputs per word (enables accurate cross-word backspace) */
  typedWords: string[];

  sessionStartTime: number | null;
  lastKeyTime:      number | null;

  totalKeystrokes:   number;
  correctKeystrokes: number;
  correctWords:      number;
  /** Word indices where the user finished with at least one error */
  errorWordIndices:  Set<number>;

  /** Per-character error tracking for weak-key heatmap */
  charStats: Map<string, { total: number; errors: number; totalLatencyMs: number }>;

  /** Raw keystroke events buffer (submitted to API on completion) */
  keystrokeEvents: KeystrokeEvent[];
}

export interface TypingEngineHandles {
  /** 2-D ref grid: charRefs[wordIdx][charIdx] = <span> DOM node */
  charRefs:  React.MutableRefObject<(HTMLSpanElement | null)[][]>;
  /** Word container refs (used for row-scroll) */
  wordRefs:  React.MutableRefObject<(HTMLSpanElement | null)[]>;
  /** The animated caret element */
  caretRef:  React.MutableRefObject<HTMLDivElement | null>;
  /** The words wrapper (scroll container) */
  wrapperRef: React.MutableRefObject<HTMLDivElement | null>;
  /** The hidden input that captures keystrokes */
  inputRef:  React.MutableRefObject<HTMLInputElement | null>;
  /** Attach to the wrapper div to capture clicks → focus hidden input */
  handleWrapperClick: () => void;
  /** The raw keydown handler (attached to the hidden input) */
  handleKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => void;
  /** Mobile soft-keyboard / IME fallback text input handler */
  handleTextInput: (text: string) => void;
  /** Re-generate a fresh session (called by "Restart" or config change) */
  startNewSession: () => void;
}

const WORD_LIST = [
  'the','be','to','of','and','a','in','that','have','it','for','not','on',
  'with','he','as','you','do','at','this','but','his','by','from','they','we',
  'say','her','she','or','an','will','my','one','all','would','there','their',
  'what','so','up','out','if','about','who','get','which','go','me','when',
  'make','can','like','time','no','just','him','know','take','people','into',
  'year','your','good','some','could','them','see','other','than','then','now',
  'look','only','come','its','over','think','also','back','after','use','two',
  'how','our','work','first','well','way','even','new','want','because','any',
  'these','give','day','most','us','great','between','need','large','often',
  'hand','high','place','hold','turn','move','live','try','run','set','plan',
  'write','read','change','keep','find','put','tell','call','here','help',
  'next','still','late','own','yet','soon','long','always','show','door','town',
  'once','real','part','open','seem','together','face','hard','cut','force',
  'natural','press','close','dark','line','serve','stand','add','clear','sense',
  'draw','step','stop','pass','reach','small','free','fact','close','power',
  'light','voice','white','black','full','fire','area','body','field','order',
  'love','point','play','small','number','off','always','move','night','live',
];

function pickWords(count: number): string[] {
  const result: string[] = [];
  for (let i = 0; i < count; i++) {
    result.push(WORD_LIST[Math.floor(Math.random() * WORD_LIST.length)]);
  }
  return result;
}

const CHAR_TO_CODE: Record<string, string> = {
  ' ':'Space','\n':'Enter','\t':'Tab',
  'a':'KeyA','b':'KeyB','c':'KeyC','d':'KeyD','e':'KeyE','f':'KeyF',
  'g':'KeyG','h':'KeyH','i':'KeyI','j':'KeyJ','k':'KeyK','l':'KeyL',
  'm':'KeyM','n':'KeyN','o':'KeyO','p':'KeyP','q':'KeyQ','r':'KeyR',
  's':'KeyS','t':'KeyT','u':'KeyU','v':'KeyV','w':'KeyW','x':'KeyX',
  'y':'KeyY','z':'KeyZ',
  '0':'Digit0',')':'Digit0','1':'Digit1','!':'Digit1','2':'Digit2','@':'Digit2',
  '3':'Digit3','#':'Digit3','4':'Digit4','$':'Digit4','5':'Digit5','%':'Digit5',
  '6':'Digit6','^':'Digit6','7':'Digit7','&':'Digit7','8':'Digit8','*':'Digit8',
  '9':'Digit9','(':'Digit9',
  '-':'Minus','_':'Minus','=':'Equal','+':'Equal',
  '[':'BracketLeft','{':'BracketLeft',']':'BracketRight','}':'BracketRight',
  '\\':'Backslash','|':'Backslash',';':'Semicolon',':':'Semicolon',
  "'":'Quote','"':'Quote',',':'Comma','<':'Comma','.':'Period','>':'Period',
  '/':'Slash','?':'Slash','`':'Backquote','~':'Backquote',
};
function charToCode(char: string): string {
  return CHAR_TO_CODE[char] ?? CHAR_TO_CODE[char.toLowerCase()] ?? `Key${char.toUpperCase()}`;
}

const setCharClass = (el: HTMLSpanElement | null | undefined, cls: string) => {
  if (el) el.className = `char ${cls}`;
};

function createFreshEngineState(): EngineState {
  return {
    wordIdx:           0,
    charIdx:           0,
    input:             '',
    typedWords:        [],
    sessionStartTime:  null,
    lastKeyTime:       null,
    totalKeystrokes:   0,
    correctKeystrokes: 0,
    correctWords:      0,
    errorWordIndices:  new Set(),
    charStats:         new Map(),
    keystrokeEvents:   [],
  };
}

export function useTypingEngine(): TypingEngineHandles {
  const words           = useTypingStore((s) => s.words);
  const sessionKey      = useTypingStore((s) => s.sessionKey);
  const initSession     = useTypingStore((s) => s.initSession);
  const setStatus       = useTypingStore((s) => s.setStatus);
  const updateLiveStats = useTypingStore((s) => s.updateLiveStats);
  const completeSession = useTypingStore((s) => s.completeSession);

  const charRefs   = useRef<(HTMLSpanElement | null)[][]>([]);
  const wordRefs   = useRef<(HTMLSpanElement | null)[]>([]);
  const caretRef   = useRef<HTMLDivElement | null>(null);
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const inputRef   = useRef<HTMLInputElement | null>(null);

  const engineRef = useRef<EngineState>(createFreshEngineState());

  const statsIntervalRef     = useRef<ReturnType<typeof setInterval> | null>(null);
  const timerIntervalRef     = useRef<ReturnType<typeof setInterval> | null>(null);
  const caretBlinkTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rafIdRef             = useRef<number | null>(null);
  const lastHandledKeyRef    = useRef<number>(sessionKey);

  const hasStartedRef    = useRef<boolean>(false);
  const timeRemainingRef = useRef<number>(useTypingStore.getState().config.duration);

  // CARET POSITIONING — direct DOM, zero React overhead
  const updateCaretPosition = useCallback(() => {
    const { wordIdx, charIdx } = engineRef.current;
    const caret   = caretRef.current;
    const wrapper = wrapperRef.current;
    if (!caret || !wrapper) return;

    const chars      = charRefs.current[wordIdx];
    const charEl     = chars?.[charIdx];
    const wordEl     = wordRefs.current[wordIdx];
    const targetEl   = charEl ?? wordEl;
    if (!targetEl) return;

    const wrapperRect = wrapper.getBoundingClientRect();
    const targetRect  = targetEl.getBoundingClientRect();

    // When at/past the end of the word, place caret on the RIGHT edge of the word
    const left = charEl
      ? targetRect.left  - wrapperRect.left
      : targetRect.right - wrapperRect.left;
    const top  = targetRect.top - wrapperRect.top + wrapper.scrollTop;

    caret.style.left   = `${left}px`;
    caret.style.top    = `${top}px`;
    caret.style.height = `${targetRect.height}px`;
  }, []);

  // ROW SCROLL — keep current word comfortably visible when moving forward or backspacing
  const scrollToCurrentWord = useCallback(() => {
    const { wordIdx } = engineRef.current;
    const wordEl  = wordRefs.current[wordIdx];
    const wrapper = wrapperRef.current;
    if (!wordEl || !wrapper) return;

    const wrapperRect = wrapper.getBoundingClientRect();
    const wordRect    = wordEl.getBoundingClientRect();
    const rowHeight   = wordRect.height + 8; // matches CSS gap: 0.5rem (8px)

    const relativeTop = wordRect.top - wrapperRect.top;
    if (relativeTop >= rowHeight * 1.5) {
      wrapper.scrollTop += rowHeight;
    } else if (relativeTop < 0) {
      wrapper.scrollTop = Math.max(0, wrapper.scrollTop + relativeTop);
    }
  }, []);

  // CARET BLINK MANAGEMENT — stop blinking while typing, resume on pause
  const setCaretTyping = useCallback((typing: boolean) => {
    const caret = caretRef.current;
    if (!caret) return;
    if (typing) {
      caret.classList.add('typing');
      if (caretBlinkTimeoutRef.current) clearTimeout(caretBlinkTimeoutRef.current);
      caretBlinkTimeoutRef.current = setTimeout(() => {
        caretRef.current?.classList.remove('typing');
      }, 700);
    } else {
      caret.classList.remove('typing');
    }
  }, []);

  const dispatchNextTarget = useCallback((wordList: string[], wIdx: number, cIdx: number) => {
    const currentWord = wordList[wIdx];
    if (!currentWord) return;
    if (cIdx < currentWord.length) {
      const ch = currentWord[cIdx]!;
      dispatchTargetChangeEvent({ code: charToCode(ch), char: ch });
    } else if (wIdx + 1 < wordList.length) {
      dispatchTargetChangeEvent({ code: 'Space', char: ' ' });
    }
  }, []);

  // COMPUTE FINAL RESULTS
  const buildResults = useCallback(() => {
    const e = engineRef.current;
    const elapsedMs = e.sessionStartTime
      ? Math.max(1, performance.now() - e.sessionStartTime)
      : 1;
    const elapsedMin = elapsedMs / 60_000;

    const correctChars = e.correctKeystrokes;
    const totalChars   = e.totalKeystrokes;
    const wpm    = Math.round((correctChars / 5) / elapsedMin);
    const rawWpm = Math.round((totalChars   / 5) / elapsedMin);
    const accuracy = totalChars > 0
      ? Math.round((correctChars / totalChars) * 100)
      : 100;

    // Build weak key map
    const weakKeyMap: Record<string, { errors: number; total: number }> = {};
    e.charStats.forEach((v, k) => {
      if (v.errors > 0) weakKeyMap[k] = { errors: v.errors, total: v.total };
    });

    const liveConfig = useTypingStore.getState().config;
    const liveWords  = useTypingStore.getState().words;
    const attemptedWords = liveConfig.mode === 'time'
      ? Math.max(1, e.wordIdx + (e.input.length > 0 ? 1 : 0))
      : liveWords.length;

    const missedWordSet = new Set<string>();
    e.errorWordIndices.forEach((idx) => {
      const w = liveWords[idx];
      if (w) missedWordSet.add(w);
    });
    if (e.input.length > 0 && liveWords[e.wordIdx] && e.input !== liveWords[e.wordIdx]!.slice(0, e.input.length)) {
      missedWordSet.add(liveWords[e.wordIdx]!);
    }

    return {
      wpm,
      rawWpm,
      accuracy,
      correctWords: e.correctWords,
      totalWords:   attemptedWords,
      correctChars,
      totalChars,
      durationMs:   elapsedMs,
      keystrokeEvents: e.keystrokeEvents,
      weakKeyMap,
      missedWords:  Array.from(missedWordSet),
    };
  }, []);

  // SESSION COMPLETION
  const finishSession = useCallback(() => {
    if (statsIntervalRef.current)  clearInterval(statsIntervalRef.current);
    if (timerIntervalRef.current)  clearInterval(timerIntervalRef.current);
    statsIntervalRef.current = null;
    timerIntervalRef.current = null;
    const finalResults = buildResults();
    useAnalyticsStore.getState().recordBigrams(finalResults.keystrokeEvents);
    completeSession(finalResults);
  }, [buildResults, completeSession]);

  // START SESSION INTERVALS (stats tick + countdown timer)
  const startIntervals = useCallback(() => {
    // 500 ms stats tick — only Zustand call during active typing
    statsIntervalRef.current = setInterval(() => {
      const e = engineRef.current;
      if (!e.sessionStartTime) return;

      const elapsedMs  = performance.now() - e.sessionStartTime;
      const elapsedMin = elapsedMs / 60_000;
      const wpm    = elapsedMin > 0
        ? Math.round((e.correctKeystrokes / 5) / elapsedMin) : 0;
      const rawWpm = elapsedMin > 0
        ? Math.round((e.totalKeystrokes / 5) / elapsedMin) : 0;
      const accuracy = e.totalKeystrokes > 0
        ? Math.round((e.correctKeystrokes / e.totalKeystrokes) * 100) : 100;

      updateLiveStats({
        wpm,
        rawWpm,
        accuracy,
        timeRemaining: Math.max(0, timeRemainingRef.current),
        wordProgress:  engineRef.current.wordIdx,
      });
    }, 500);

    // 1 s countdown timer (time mode only)
    const { mode, duration } = useTypingStore.getState().config;
    if (mode === 'time') {
      timeRemainingRef.current = duration;
      timerIntervalRef.current = setInterval(() => {
        timeRemainingRef.current -= 1;
        if (timeRemainingRef.current <= 0) {
          clearInterval(timerIntervalRef.current!);
          timerIntervalRef.current = null;
          finishSession();
        }
      }, 1000);
    }
  }, [finishSession, updateLiveStats]);

  const resetEngineAndDom = useCallback((wordList: string[], duration: number) => {
    if (statsIntervalRef.current)     clearInterval(statsIntervalRef.current);
    if (timerIntervalRef.current)     clearInterval(timerIntervalRef.current);
    if (caretBlinkTimeoutRef.current) clearTimeout(caretBlinkTimeoutRef.current);
    statsIntervalRef.current     = null;
    timerIntervalRef.current     = null;
    caretBlinkTimeoutRef.current = null;

    engineRef.current = createFreshEngineState();
    hasStartedRef.current = false;
    timeRemainingRef.current = duration;

    if (rafIdRef.current !== null) cancelAnimationFrame(rafIdRef.current);
    rafIdRef.current = requestAnimationFrame(() => {
      rafIdRef.current = null;
      charRefs.current.forEach((wordChars) =>
        wordChars?.forEach((el) => setCharClass(el, '')),
      );
      wordRefs.current.forEach((el) => {
        if (el) el.className = 'word';
      });
      if (wrapperRef.current) wrapperRef.current.scrollTop = 0;
      updateCaretPosition();
      dispatchNextTarget(wordList, 0, 0);
      inputRef.current?.focus();
    });
  }, [updateCaretPosition, dispatchNextTarget]);

  // START NEW SESSION (called on mount + when config changes + restart)
  const startNewSession = useCallback(() => {
    const liveConfig = useTypingStore.getState().config;
    const liveWords  = useTypingStore.getState().words;

    let newWords: string[];
    if (liveConfig.lessonId && liveWords.length > 0) {
      newWords = liveWords;
    } else if (liveConfig.lessonId && liveWords.length === 0) {
      console.error(
        '[Engine] CONFIG ERROR: lessonId is set but liveWords is empty.',
        `lessonId="${liveConfig.lessonId}"`,
      );
      newWords = ['CONFIG-ERROR', 'MISSING-WORDS'];
    } else if (liveConfig.practiceKind === 'custom' && liveWords.length > 0) {
      newWords = liveWords;
    } else if (liveConfig.practiceKind === 'code') {
      newWords = pickRandomCodeSnippet().words;
    } else if (liveConfig.practiceKind === 'quote' || liveConfig.mode === 'quote') {
      newWords = pickRandomQuote().words;
    } else if (liveConfig.practiceKind === 'daily') {
      newWords = getLocalDailyChallengeWords().words;
    } else {
      const count = liveConfig.mode === 'time'
        ? Math.max(liveConfig.wordCount, 200)
        : liveConfig.wordCount;
      newWords = applyPracticeModifiers(pickWords(count), {
        punctuation: liveConfig.punctuation,
        numbers:     liveConfig.numbers,
      });
    }

    initSession(liveConfig, newWords);
    lastHandledKeyRef.current = useTypingStore.getState().sessionKey;
    resetEngineAndDom(newWords, liveConfig.duration);
  }, [initSession, resetEngineAndDom]);

  // CORE KEYSTROKE HANDLER — the hot path. Zero Zustand calls here.
  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === 'Tab') { e.preventDefault(); return; }
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      if (useTypingStore.getState().status === 'finished') return;

      const eng  = engineRef.current;
      const word = words[eng.wordIdx];
      if (!word) return;

      // Handle Backspace (never starts the session timer)
      if (e.key === 'Backspace') {
        e.preventDefault();
        if (!hasStartedRef.current) return;
        const now = performance.now();
        eng.lastKeyTime = now;

        if (eng.charIdx > 0) {
          eng.charIdx--;
          const removedChar = eng.input.slice(-1);
          if (removedChar === word[eng.charIdx] && eng.correctKeystrokes > 0) {
            eng.correctKeystrokes--;
          }
          eng.input = eng.input.slice(0, -1);
          setCharClass(charRefs.current[eng.wordIdx]?.[eng.charIdx], '');
        } else if (eng.wordIdx > 0 && eng.input === '') {
          eng.wordIdx--;
          const prevWord  = words[eng.wordIdx];
          const prevTyped = eng.typedWords[eng.wordIdx] ?? '';
          eng.typedWords.pop();

          // Revert word-level correctness stats for the previous word
          if (eng.errorWordIndices.has(eng.wordIdx)) {
            eng.errorWordIndices.delete(eng.wordIdx);
          } else if (prevTyped === prevWord && eng.correctWords > 0) {
            eng.correctWords--;
          }

          eng.input   = prevTyped;
          eng.charIdx = Math.min(prevTyped.length, prevWord.length);
          if (wordRefs.current[eng.wordIdx]) {
            wordRefs.current[eng.wordIdx]!.className = 'word';
          }
          scrollToCurrentWord();
        }
        updateCaretPosition();
        dispatchNextTarget(words, eng.wordIdx, eng.charIdx);
        return;
      }

      // Handle Space (only advances after typing at least 1 char; never starts timer)
      if (e.key === ' ') {
        e.preventDefault();
        if (!hasStartedRef.current || eng.input.length === 0) return;

        const now     = performance.now();
        const latency = eng.lastKeyTime ? now - eng.lastKeyTime : 0;
        const clampedLatency = Math.min(ANTI_CHEAT.MAX_KEYSTROKE_LATENCY_MS, Math.max(0, Math.round(latency)));
        eng.lastKeyTime = now;

        const isWordCorrect = eng.input === word;
        eng.typedWords[eng.wordIdx] = eng.input;

        if (isWordCorrect) {
          eng.correctWords++;
        } else {
          eng.errorWordIndices.add(eng.wordIdx);
          if (wordRefs.current[eng.wordIdx]) {
            wordRefs.current[eng.wordIdx]!.className = 'word word-error';
          }
        }

        // Record Space keystroke for accurate standard WPM and weak-key analytics
        const isSpaceCorrect = eng.charIdx >= word.length;
        playKeySound(useSettingsStore.getState().soundPack, isSpaceCorrect);
        eng.totalKeystrokes++;
        if (isSpaceCorrect) eng.correctKeystrokes++;

        const spaceStat = eng.charStats.get(' ') ?? { total: 0, errors: 0, totalLatencyMs: 0 };
        eng.charStats.set(' ', {
          total:          spaceStat.total + 1,
          errors:         spaceStat.errors + (isSpaceCorrect ? 0 : 1),
          totalLatencyMs: spaceStat.totalLatencyMs + clampedLatency,
        });

        const absPos = words.slice(0, eng.wordIdx).join(' ').length +
                       (eng.wordIdx > 0 ? 1 : 0) + eng.charIdx;
        eng.keystrokeEvents.push({
          key:         ' ',
          expectedKey: ' ',
          isCorrect:   isSpaceCorrect,
          latencyMs:   clampedLatency,
          position:    absPos,
          timestamp:   Math.round(now - (eng.sessionStartTime ?? now)),
        });

        dispatchKeyPressEvent({
          code:       'Space',
          key:        ' ',
          isCorrect:  isSpaceCorrect,
          targetChar: ' ',
        });

        // Advance to next word
        eng.wordIdx++;
        eng.charIdx = 0;
        eng.input   = '';

        if (eng.wordIdx >= words.length) {
          finishSession();
          return;
        }

        scrollToCurrentWord();
        updateCaretPosition();
        setCaretTyping(true);
        dispatchNextTarget(words, eng.wordIdx, 0);
        return;
      }

      // Only printable single characters reach here — ignore Shift, CapsLock, Arrows, etc.
      if (e.key.length !== 1) return;
      e.preventDefault();

      // Start session on the first actual printable character
      if (!hasStartedRef.current) {
        hasStartedRef.current = true;
        eng.sessionStartTime  = performance.now();
        eng.lastKeyTime       = eng.sessionStartTime;
        setStatus('running');
        startIntervals();
      }

      const now     = performance.now();
      const latency = eng.lastKeyTime ? now - eng.lastKeyTime : 0;
      const clampedLatency = Math.min(ANTI_CHEAT.MAX_KEYSTROKE_LATENCY_MS, Math.max(0, Math.round(latency)));
      eng.lastKeyTime = now;

      const { wordIdx, charIdx } = eng;
      const isAtWordEnd = charIdx >= word.length;
      // If user typed past the word's length, expected char is Space (never undefined)
      const expectedChar = isAtWordEnd ? ' ' : word[charIdx];
      const isCorrect    = !isAtWordEnd && e.key === expectedChar;
      playKeySound(useSettingsStore.getState().soundPack, isCorrect);

      // Track stats
      eng.totalKeystrokes++;
      if (isCorrect) eng.correctKeystrokes++;

      const existing = eng.charStats.get(expectedChar) ?? { total: 0, errors: 0, totalLatencyMs: 0 };
      eng.charStats.set(expectedChar, {
        total:          existing.total + 1,
        errors:         existing.errors + (isCorrect ? 0 : 1),
        totalLatencyMs: existing.totalLatencyMs + clampedLatency,
      });

      const absPosition = words.slice(0, wordIdx).join(' ').length +
                          (wordIdx > 0 ? 1 : 0) + charIdx;
      eng.keystrokeEvents.push({
        key:         e.key,
        expectedKey: expectedChar,
        isCorrect,
        latencyMs:   clampedLatency,
        position:    absPosition,
        timestamp:   Math.round(now - (eng.sessionStartTime ?? now)),
      });

      dispatchKeyPressEvent({
        code:       e.code,
        key:        e.key,
        isCorrect,
        targetChar: expectedChar,
      });

      if (!isAtWordEnd) {
        setCharClass(
          charRefs.current[wordIdx]?.[charIdx],
          isCorrect ? 'correct' : 'incorrect',
        );
        eng.input  += e.key;
        eng.charIdx = charIdx + 1;

        // Auto-finish on the final character of the last word in Words/Lesson mode
        const liveMode = useTypingStore.getState().config.mode;
        if (
          liveMode !== 'time' &&
          wordIdx === words.length - 1 &&
          eng.charIdx === word.length &&
          eng.input === word
        ) {
          eng.correctWords++;
          finishSession();
          return;
        }
      }

      dispatchNextTarget(words, wordIdx, eng.charIdx);
      updateCaretPosition();
      setCaretTyping(true);
    },
    [words, setStatus, startIntervals, updateCaretPosition,
     scrollToCurrentWord, setCaretTyping, finishSession, dispatchNextTarget],
  );

  // Mobile soft-keyboard / IME fallback: feed committed characters into handleKeyDown
  // Distributes elapsed time across multi-char IME/swipe commits so latencyMs isn't 0ms
  const handleTextInput = useCallback((text: string) => {
    const chars = Array.from(text);
    const eng   = engineRef.current;
    const now   = performance.now();
    const totalElapsed = eng.lastKeyTime ? Math.max(45 * chars.length, now - eng.lastKeyTime) : 85 * chars.length;
    const perCharMs    = chars.length > 1 ? Math.max(45, Math.round(totalElapsed / chars.length)) : 0;

    chars.forEach((ch, idx) => {
      if (chars.length > 1 && idx > 0 && eng.lastKeyTime !== null) {
        eng.lastKeyTime = performance.now() - perCharMs;
      }
      const synthetic = {
        key: ch,
        code: charToCode(ch),
        ctrlKey: false,
        altKey: false,
        metaKey: false,
        preventDefault: () => {},
      } as React.KeyboardEvent<HTMLInputElement>;
      handleKeyDown(synthetic);
    });
  }, [handleKeyDown]);

  // WRAPPER CLICK → focus hidden input
  const handleWrapperClick = useCallback(() => {
    inputRef.current?.focus();
  }, []);

  // Init on mount
  useEffect(() => {
    startNewSession();
    return () => {
      if (statsIntervalRef.current)     clearInterval(statsIntervalRef.current);
      if (timerIntervalRef.current)     clearInterval(timerIntervalRef.current);
      if (caretBlinkTimeoutRef.current) clearTimeout(caretBlinkTimeoutRef.current);
      if (rafIdRef.current !== null)    cancelAnimationFrame(rafIdRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Reset engine state whenever initSession() is called externally (e.g. ForgePanel drill launch)
  useEffect(() => {
    if (sessionKey === lastHandledKeyRef.current) return;
    lastHandledKeyRef.current = sessionKey;
    const { words: liveWords, config: liveConfig } = useTypingStore.getState();
    resetEngineAndDom(liveWords, liveConfig.duration);
  }, [sessionKey, resetEngineAndDom]);

  // Keep caret aligned on window resize, sidebar toggle, or WordDisplay remount
  const caretStyle = useSettingsStore((s) => s.caretStyle);
  const fontSize   = useSettingsStore((s) => s.fontSize);
  useEffect(() => {
    const wrapper = wrapperRef.current;
    if (!wrapper || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => updateCaretPosition());
    ro.observe(wrapper);
    return () => ro.disconnect();
  }, [updateCaretPosition, sessionKey, caretStyle, fontSize]);

  // Move caret to position 0 after words load
  useEffect(() => {
    if (words.length > 0) {
      const id = requestAnimationFrame(() => updateCaretPosition());
      return () => cancelAnimationFrame(id);
    }
  }, [words, updateCaretPosition]);

  return {
    charRefs,
    wordRefs,
    caretRef,
    wrapperRef,
    inputRef,
    handleWrapperClick,
    handleKeyDown,
    handleTextInput,
    startNewSession,
  };
}
