'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { TARGET_CHANGE_EVENT, type TargetChangeEventDetail } from '@/hooks/useKeyboardBridge';
import { useSettingsStore, type KeyboardLayoutId } from '@/store/settingsStore';

interface KeyDef {
  code:    string;
  char:    string;
  display: string;
  shift?:  string;
  flex?:   number;
  hand:    'L' | 'R';
  finger:  string;
  color:   'rose' | 'amber' | 'emerald' | 'sky' | 'violet';
}

const BASE_ROWS: KeyDef[][] = [
  [
    { code: 'Backquote',    char: '`', display: '`', shift: '~', hand: 'L', finger: 'Left Pinky',   color: 'rose' },
    { code: 'Digit1',       char: '1', display: '1', shift: '!', hand: 'L', finger: 'Left Pinky',   color: 'rose' },
    { code: 'Digit2',       char: '2', display: '2', shift: '@', hand: 'L', finger: 'Left Ring',    color: 'amber' },
    { code: 'Digit3',       char: '3', display: '3', shift: '#', hand: 'L', finger: 'Left Middle',  color: 'emerald' },
    { code: 'Digit4',       char: '4', display: '4', shift: '$', hand: 'L', finger: 'Left Index',   color: 'sky' },
    { code: 'Digit5',       char: '5', display: '5', shift: '%', hand: 'L', finger: 'Left Index',   color: 'sky' },
    { code: 'Digit6',       char: '6', display: '6', shift: '^', hand: 'R', finger: 'Right Index',  color: 'sky' },
    { code: 'Digit7',       char: '7', display: '7', shift: '&', hand: 'R', finger: 'Right Index',  color: 'sky' },
    { code: 'Digit8',       char: '8', display: '8', shift: '*', hand: 'R', finger: 'Right Middle', color: 'emerald' },
    { code: 'Digit9',       char: '9', display: '9', shift: '(', hand: 'R', finger: 'Right Ring',   color: 'amber' },
    { code: 'Digit0',       char: '0', display: '0', shift: ')', hand: 'R', finger: 'Right Pinky',  color: 'rose' },
    { code: 'Minus',        char: '-', display: '-', shift: '_', hand: 'R', finger: 'Right Pinky',  color: 'rose' },
    { code: 'Equal',        char: '=', display: '=', shift: '+', hand: 'R', finger: 'Right Pinky',  color: 'rose' },
    { code: 'Backspace',    char: 'backspace', display: '⌫', flex: 1.5, hand: 'R', finger: 'Right Pinky', color: 'rose' },
  ],
  [
    { code: 'Tab',          char: 'tab', display: 'tab', flex: 1.5, hand: 'L', finger: 'Left Pinky', color: 'rose' },
    { code: 'KeyQ',         char: 'q', display: 'Q', hand: 'L', finger: 'Left Pinky',   color: 'rose' },
    { code: 'KeyW',         char: 'w', display: 'W', hand: 'L', finger: 'Left Ring',    color: 'amber' },
    { code: 'KeyE',         char: 'e', display: 'E', hand: 'L', finger: 'Left Middle',  color: 'emerald' },
    { code: 'KeyR',         char: 'r', display: 'R', hand: 'L', finger: 'Left Index',   color: 'sky' },
    { code: 'KeyT',         char: 't', display: 'T', hand: 'L', finger: 'Left Index',   color: 'sky' },
    { code: 'KeyY',         char: 'y', display: 'Y', hand: 'R', finger: 'Right Index',  color: 'sky' },
    { code: 'KeyU',         char: 'u', display: 'U', hand: 'R', finger: 'Right Index',  color: 'sky' },
    { code: 'KeyI',         char: 'i', display: 'I', hand: 'R', finger: 'Right Middle', color: 'emerald' },
    { code: 'KeyO',         char: 'o', display: 'O', hand: 'R', finger: 'Right Ring',   color: 'amber' },
    { code: 'KeyP',         char: 'p', display: 'P', hand: 'R', finger: 'Right Pinky',  color: 'rose' },
    { code: 'BracketLeft',  char: '[', display: '[', shift: '{', hand: 'R', finger: 'Right Pinky', color: 'rose' },
    { code: 'BracketRight', char: ']', display: ']', shift: '}', hand: 'R', finger: 'Right Pinky', color: 'rose' },
    { code: 'Backslash',    char: '\\', display: '\\', shift: '|', hand: 'R', finger: 'Right Pinky', color: 'rose' },
  ],
  [
    { code: 'CapsLock',     char: 'capslock', display: 'caps', flex: 1.75, hand: 'L', finger: 'Left Pinky', color: 'rose' },
    { code: 'KeyA',         char: 'a', display: 'A', hand: 'L', finger: 'Left Pinky',   color: 'rose' },
    { code: 'KeyS',         char: 's', display: 'S', hand: 'L', finger: 'Left Ring',    color: 'amber' },
    { code: 'KeyD',         char: 'd', display: 'D', hand: 'L', finger: 'Left Middle',  color: 'emerald' },
    { code: 'KeyF',         char: 'f', display: 'F', hand: 'L', finger: 'Left Index',   color: 'sky' },
    { code: 'KeyG',         char: 'g', display: 'G', hand: 'L', finger: 'Left Index',   color: 'sky' },
    { code: 'KeyH',         char: 'h', display: 'H', hand: 'R', finger: 'Right Index',  color: 'sky' },
    { code: 'KeyJ',         char: 'j', display: 'J', hand: 'R', finger: 'Right Index',  color: 'sky' },
    { code: 'KeyK',         char: 'k', display: 'K', hand: 'R', finger: 'Right Middle', color: 'emerald' },
    { code: 'KeyL',         char: 'l', display: 'L', hand: 'R', finger: 'Right Ring',   color: 'amber' },
    { code: 'Semicolon',    char: ';', display: ';', shift: ':', hand: 'R', finger: 'Right Pinky', color: 'rose' },
    { code: 'Quote',        char: "'", display: "'", shift: '"', hand: 'R', finger: 'Right Pinky', color: 'rose' },
    { code: 'Enter',        char: 'enter', display: 'enter', flex: 2.25, hand: 'R', finger: 'Right Pinky', color: 'rose' },
  ],
  [
    { code: 'ShiftLeft',    char: 'shiftleft', display: 'shift', flex: 2.25, hand: 'L', finger: 'Left Pinky', color: 'rose' },
    { code: 'KeyZ',         char: 'z', display: 'Z', hand: 'L', finger: 'Left Pinky',   color: 'rose' },
    { code: 'KeyX',         char: 'x', display: 'X', hand: 'L', finger: 'Left Ring',    color: 'amber' },
    { code: 'KeyC',         char: 'c', display: 'C', hand: 'L', finger: 'Left Middle',  color: 'emerald' },
    { code: 'KeyV',         char: 'v', display: 'V', hand: 'L', finger: 'Left Index',   color: 'sky' },
    { code: 'KeyB',         char: 'b', display: 'B', hand: 'L', finger: 'Left Index',   color: 'sky' },
    { code: 'KeyN',         char: 'n', display: 'N', hand: 'R', finger: 'Right Index',  color: 'sky' },
    { code: 'KeyM',         char: 'm', display: 'M', hand: 'R', finger: 'Right Index',  color: 'sky' },
    { code: 'Comma',        char: ',', display: ',', shift: '<', hand: 'R', finger: 'Right Middle', color: 'emerald' },
    { code: 'Period',       char: '.', display: '.', shift: '>', hand: 'R', finger: 'Right Ring',   color: 'amber' },
    { code: 'Slash',        char: '/', display: '/', shift: '?', hand: 'R', finger: 'Right Pinky',  color: 'rose' },
    { code: 'ShiftRight',   char: 'shiftright', display: 'shift', flex: 2.75, hand: 'R', finger: 'Right Pinky', color: 'rose' },
  ],
  [
    { code: 'ControlLeft',  char: 'ctrlleft',  display: 'ctrl', flex: 1.25, hand: 'L', finger: 'Left Pinky',  color: 'rose' },
    { code: 'AltLeft',      char: 'altleft',   display: 'alt',  flex: 1.25, hand: 'L', finger: 'Left Thumb',  color: 'violet' },
    { code: 'Space',        char: ' ',         display: '⎵',    flex: 6,    hand: 'R', finger: 'Thumb',       color: 'violet' },
    { code: 'AltRight',     char: 'altright',  display: 'alt',  flex: 1.25, hand: 'R', finger: 'Right Thumb', color: 'violet' },
    { code: 'ControlRight', char: 'ctrlright', display: 'ctrl', flex: 1.25, hand: 'R', finger: 'Right Pinky', color: 'rose' },
  ],
];

const LAYOUT_OVERRIDES: Record<KeyboardLayoutId, Record<string, { char: string; display: string; shift?: string }>> = {
  qwerty: {},
  dvorak: {
    Minus: { char: '[', display: '[', shift: '{' }, Equal: { char: ']', display: ']', shift: '}' },
    KeyQ: { char: "'", display: "'", shift: '"' }, KeyW: { char: ',', display: ',', shift: '<' },
    KeyE: { char: '.', display: '.', shift: '>' }, KeyR: { char: 'p', display: 'P' }, KeyT: { char: 'y', display: 'Y' },
    KeyY: { char: 'f', display: 'F' }, KeyU: { char: 'g', display: 'G' }, KeyI: { char: 'c', display: 'C' },
    KeyO: { char: 'r', display: 'R' }, KeyP: { char: 'l', display: 'L' },
    BracketLeft: { char: '/', display: '/', shift: '?' }, BracketRight: { char: '=', display: '=', shift: '+' },
    KeyA: { char: 'a', display: 'A' }, KeyS: { char: 'o', display: 'O' }, KeyD: { char: 'e', display: 'E' },
    KeyF: { char: 'u', display: 'U' }, KeyG: { char: 'i', display: 'I' }, KeyH: { char: 'd', display: 'D' },
    KeyJ: { char: 'h', display: 'H' }, KeyK: { char: 't', display: 'T' }, KeyL: { char: 'n', display: 'N' },
    Semicolon: { char: 's', display: 'S' }, Quote: { char: '-', display: '-', shift: '_' },
    KeyZ: { char: ';', display: ';', shift: ':' }, KeyX: { char: 'q', display: 'Q' }, KeyC: { char: 'j', display: 'J' },
    KeyV: { char: 'k', display: 'K' }, KeyB: { char: 'x', display: 'X' }, KeyN: { char: 'b', display: 'B' },
    KeyM: { char: 'm', display: 'M' }, Comma: { char: 'w', display: 'W' }, Period: { char: 'v', display: 'V' },
    Slash: { char: 'z', display: 'Z' },
  },
  colemak: {
    KeyE: { char: 'f', display: 'F' }, KeyR: { char: 'p', display: 'P' }, KeyT: { char: 'g', display: 'G' },
    KeyY: { char: 'j', display: 'J' }, KeyU: { char: 'l', display: 'L' }, KeyI: { char: 'u', display: 'U' },
    KeyO: { char: 'y', display: 'Y' }, KeyP: { char: ';', display: ';', shift: ':' },
    KeyS: { char: 'r', display: 'R' }, KeyD: { char: 's', display: 'S' }, KeyF: { char: 't', display: 'T' },
    KeyG: { char: 'd', display: 'D' }, KeyJ: { char: 'n', display: 'N' }, KeyK: { char: 'e', display: 'E' },
    KeyL: { char: 'i', display: 'I' }, Semicolon: { char: 'o', display: 'O' }, KeyN: { char: 'k', display: 'K' },
  },
};

const COLOR_CLASSES: Record<
  KeyDef['color'],
  { bgAllowed: string; borderAllowed: string; textAllowed: string; bgPressed: string; borderPressed: string; shadowPressed: string; dot: string }
> = {
  rose: {
    bgAllowed: 'bg-rose-500/20 dark:bg-rose-500/10', borderAllowed: 'border-rose-500/50', textAllowed: 'text-rose-600 dark:text-rose-400',
    bgPressed: 'bg-rose-500', borderPressed: 'border-rose-400', shadowPressed: 'shadow-[0_0_12px_rgba(244,63,94,0.6)]', dot: 'bg-rose-500',
  },
  amber: {
    bgAllowed: 'bg-amber-500/20 dark:bg-amber-500/10', borderAllowed: 'border-amber-500/50', textAllowed: 'text-amber-600 dark:text-amber-400',
    bgPressed: 'bg-amber-500', borderPressed: 'border-amber-400', shadowPressed: 'shadow-[0_0_12px_rgba(245,158,11,0.6)]', dot: 'bg-amber-500',
  },
  emerald: {
    bgAllowed: 'bg-emerald-500/20 dark:bg-emerald-500/10', borderAllowed: 'border-emerald-500/50', textAllowed: 'text-emerald-700 dark:text-emerald-400',
    bgPressed: 'bg-emerald-500', borderPressed: 'border-emerald-400', shadowPressed: 'shadow-[0_0_12px_rgba(16,185,129,0.6)]', dot: 'bg-emerald-500',
  },
  sky: {
    bgAllowed: 'bg-sky-500/20 dark:bg-sky-500/10', borderAllowed: 'border-sky-500/50', textAllowed: 'text-sky-600 dark:text-sky-400',
    bgPressed: 'bg-sky-500', borderPressed: 'border-sky-400', shadowPressed: 'shadow-[0_0_12px_rgba(14,165,233,0.6)]', dot: 'bg-sky-500',
  },
  violet: {
    bgAllowed: 'bg-violet-500/20 dark:bg-violet-500/10', borderAllowed: 'border-violet-500/50', textAllowed: 'text-violet-600 dark:text-violet-400',
    bgPressed: 'bg-violet-500', borderPressed: 'border-violet-400', shadowPressed: 'shadow-[0_0_12px_rgba(139,92,246,0.6)]', dot: 'bg-violet-500',
  },
};

export interface LiveKeyboardProps {
  mode:        'lesson' | 'practice';
  allowedKeys: string[];
}

interface KeyCapProps {
  keyDef:      KeyDef;
  isAllowed:   boolean;
  isPressed:   boolean;
  isTarget:    boolean;
}

const KeyCap = React.memo(function KeyCap({ keyDef, isAllowed, isPressed, isTarget }: KeyCapProps) {
  const colors = COLOR_CLASSES[keyDef.color];

  let bgClass        = 'bg-surface-1';
  let borderClass    = 'border-surface-2';
  let textClass      = 'text-untyped';
  let shadowClass    = 'shadow-sm';
  let transformClass = '';

  if (isAllowed && !isPressed) {
    bgClass     = colors.bgAllowed;
    borderClass = colors.borderAllowed;
    textClass   = colors.textAllowed;
    shadowClass = '';
  }

  if (isTarget && !isPressed) {
    bgClass     = 'bg-violet/20';
    borderClass = 'border-violet ring-1 ring-violet/60';
    textClass   = 'text-violet font-bold';
    shadowClass = 'shadow-[0_0_10px_rgba(0,102,204,0.28)]';
  }

  if (isPressed) {
    bgClass        = colors.bgPressed;
    borderClass    = colors.borderPressed;
    textClass      = 'text-white';
    shadowClass    = colors.shadowPressed;
    transformClass = 'translate-y-[2px]';
  }

  return (
    <div
      className={[
        'relative flex items-center justify-center',
        'h-9 min-w-[2rem] rounded-lg border select-none transition-all',
        isPressed ? 'duration-[30ms]' : 'duration-150',
        bgClass, borderClass, textClass, shadowClass, transformClass,
        'text-[10px] font-mono font-medium tracking-wide',
        keyDef.flex && keyDef.flex > 1 ? 'text-[8px]' : '',
      ].filter(Boolean).join(' ')}
      style={{ flex: keyDef.flex ?? 1 }}
      aria-label={keyDef.display}
    >
      <span style={{ pointerEvents: 'none', userSelect: 'none' }}>
        {keyDef.display}
      </span>

      {keyDef.shift && (
        <span
          className="absolute top-0.5 left-1 text-[7px] opacity-45"
          style={{ pointerEvents: 'none', userSelect: 'none' }}
        >
          {keyDef.shift}
        </span>
      )}

      {isPressed && (
        <span
          className="absolute bottom-0 left-1 right-1 h-[2px] rounded-full bg-white/30"
          style={{ pointerEvents: 'none' }}
        />
      )}

      {isAllowed && !isPressed && !isTarget && (
        <span
          className={`absolute bottom-[3px] left-1/2 -translate-x-1/2 w-1 h-1 rounded-full ${colors.dot} opacity-50`}
          style={{ pointerEvents: 'none' }}
        />
      )}
    </div>
  );
});

const LiveKeyboard = React.memo(function LiveKeyboard({
  mode,
  allowedKeys,
}: LiveKeyboardProps) {
  const keyboardLayout  = useSettingsStore((s) => s.keyboardLayout);
  const showFingerGuide = useSettingsStore((s) => s.showFingerGuide);

  const [pressedCodes, setPressedCodes] = useState<Set<string>>(() => new Set());
  const [targetChar,   setTargetChar]   = useState<string | null>(null);

  const rows = useMemo<KeyDef[][]>(() => {
    const overrides = LAYOUT_OVERRIDES[keyboardLayout] ?? {};
    return BASE_ROWS.map((row) =>
      row.map((k) => {
        const ov = overrides[k.code];
        return ov ? { ...k, ...ov, shift: ov.shift } : k;
      }),
    );
  }, [keyboardLayout]);

  const flatKeys = useMemo(() => rows.flat(), [rows]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || e.key === 'Tab') return;
      setPressedCodes((prev) => {
        if (prev.has(e.code)) return prev;
        const next = new Set(prev);
        next.add(e.code);
        return next;
      });
    };
    const onKeyUp = (e: KeyboardEvent) => {
      setPressedCodes((prev) => {
        if (!prev.has(e.code)) return prev;
        const next = new Set(prev);
        next.delete(e.code);
        return next;
      });
    };
    const onBlur = () => setPressedCodes(new Set());

    const onTarget = (e: Event) => {
      const detail = (e as CustomEvent<TargetChangeEventDetail>).detail;
      if (detail.char !== undefined) {
        setTargetChar(detail.char);
      } else if (detail.code === 'Space') {
        setTargetChar(' ');
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup',   onKeyUp);
    window.addEventListener('blur',    onBlur);
    window.addEventListener(TARGET_CHANGE_EVENT, onTarget);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup',   onKeyUp);
      window.removeEventListener('blur',    onBlur);
      window.removeEventListener(TARGET_CHANGE_EVENT, onTarget);
    };
  }, []);

  const allowedSet = useMemo(() => {
    const s = new Set<string>();
    for (const k of allowedKeys) {
      s.add(k);
      s.add(k.toLowerCase());
    }
    return s;
  }, [allowedKeys]);

  // Resolve target physical key & opposite Shift key requirement
  const targetMeta = useMemo(() => {
    if (!targetChar) return null;
    const matched = flatKeys.find(
      (k) => k.char === targetChar.toLowerCase() || k.shift === targetChar,
    );
    if (!matched) return null;
    const needsShift =
      (targetChar >= 'A' && targetChar <= 'Z') ||
      (matched.shift !== undefined && matched.shift === targetChar);
    const shiftCode = needsShift ? (matched.hand === 'L' ? 'ShiftRight' : 'ShiftLeft') : null;
    const shiftLabel = shiftCode === 'ShiftRight' ? 'Right Shift' : shiftCode === 'ShiftLeft' ? 'Left Shift' : null;
    return { keyDef: matched, needsShift, shiftCode, shiftLabel };
  }, [targetChar, flatKeys]);

  return (
    <div
      className="w-full max-w-2xl mx-auto select-none"
      aria-label="Ghost keyboard — visual key indicator"
      role="presentation"
    >
      {/* Interactive Finger & Opposite-Shift Guide */}
      {showFingerGuide && targetMeta && (
        <div className="flex items-center justify-center gap-2 mb-2 text-[11px] font-mono">
          <span className="px-2 py-0.5 rounded-md bg-violet/15 border border-violet/30 text-violet font-semibold">
            {targetChar === ' ' ? 'Space' : targetChar}
          </span>
          <span className="text-muted">
            {targetMeta.shiftLabel ? `${targetMeta.shiftLabel} + ` : ''}
            <span className="text-correct font-medium">{targetMeta.keyDef.finger}</span>
          </span>
          {keyboardLayout !== 'qwerty' && (
            <span className="text-[9px] uppercase px-1.5 py-0.5 rounded bg-surface-2 text-untyped">
              {keyboardLayout}
            </span>
          )}
        </div>
      )}

      <div className="flex flex-col gap-[3px]">
        {rows.map((row, rowIdx) => (
          <div key={rowIdx} className="flex gap-[3px] w-full">
            {row.map((keyDef) => {
              const isAllowed =
                mode === 'lesson' &&
                (allowedSet.has(keyDef.char) || Boolean(keyDef.shift && allowedSet.has(keyDef.shift)));
              const isPressed = pressedCodes.has(keyDef.code);
              const isTarget  =
                Boolean(targetMeta) &&
                (targetMeta!.keyDef.code === keyDef.code || targetMeta!.shiftCode === keyDef.code);

              return (
                <KeyCap
                  key={keyDef.code}
                  keyDef={keyDef}
                  isAllowed={isAllowed}
                  isPressed={isPressed}
                  isTarget={isTarget}
                />
              );
            })}
          </div>
        ))}
      </div>

      {mode === 'lesson' && allowedKeys.length > 0 && (
        <div className="flex items-center gap-4 mt-2 px-1 justify-end">
          <div className="flex items-center gap-1.5">
            <div className="flex items-center gap-0.5">
              <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />
              <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
              <span className="w-1.5 h-1.5 rounded-full bg-sky-500" />
              <span className="w-1.5 h-1.5 rounded-full bg-violet-500" />
            </div>
            <span className="text-[9px] font-mono text-untyped">finger zones</span>
          </div>
          <span className="flex items-center gap-1.5 text-[9px] font-mono text-untyped">
            <span className="w-2 h-2 rounded-sm bg-surface-4 border border-surface-3" />
            pressed
          </span>
        </div>
      )}
    </div>
  );
});

LiveKeyboard.displayName = 'LiveKeyboard';
export default LiveKeyboard;
