'use client';

import { useEffect, useRef } from 'react';
import { useKeyboardStore } from '@/store/keyboardStore';
import { useTypingStore, selectStatus, selectResults } from '@/store/typingStore';
import { KEYBOARD_BRIDGE_RELEASE_DELAY_MS } from '@keystra/shared';


export interface KeyPressEventDetail {
  code:      string;   // KeyboardEvent.code
  key:       string;   // KeyboardEvent.key
  isCorrect: boolean;
  targetChar:string;
}

/** Dispatch this from the typing engine on each character keystroke */
export const KEYPRESS_EVENT = 'tm:keypress' as const;

export function dispatchKeyPressEvent(detail: KeyPressEventDetail) {
  window.dispatchEvent(new CustomEvent(KEYPRESS_EVENT, { detail }));
}

/** Dispatch this from the engine when target character changes */
export const TARGET_CHANGE_EVENT = 'tm:targetchange' as const;

export interface TargetChangeEventDetail {
  code: string;
  char?: string;
}

export function dispatchTargetChangeEvent(detail: TargetChangeEventDetail) {
  window.dispatchEvent(new CustomEvent(TARGET_CHANGE_EVENT, { detail }));
}


export function useKeyboardBridge() {
  const pressKey       = useKeyboardStore((s) => s.pressKey);
  const releaseKey     = useKeyboardStore((s) => s.releaseKey);
  const clearKeyError  = useKeyboardStore((s) => s.clearKeyError);
  const setTargetKey   = useKeyboardStore((s) => s.setTargetKey);
  const resetKeyStates = useKeyboardStore((s) => s.resetKeyStates);
  const setHeatmapData = useKeyboardStore((s) => s.setHeatmapData);
  const keyLookup      = useKeyboardStore((s) => s.keyLookup);

  const releaseTimers = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const errorTimers   = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  useEffect(() => {
    const handleKeyPress = (e: Event) => {
      const { code, isCorrect } = (e as CustomEvent<KeyPressEventDetail>).detail;
      if (!keyLookup) return;

      const keyDef = keyLookup[code];
      if (!keyDef) return;

      const keyId = keyDef.id;

      const existingRelease = releaseTimers.current.get(keyId);
      if (existingRelease) clearTimeout(existingRelease);

      if (!isCorrect) {
        const existingError = errorTimers.current.get(keyId);
        if (existingError) clearTimeout(existingError);
      }

      pressKey(keyId, isCorrect);

      const timer = setTimeout(() => {
        releaseKey(keyId);
        releaseTimers.current.delete(keyId);

        if (!isCorrect) {
          const errTimer = setTimeout(() => {
            clearKeyError(keyId);
            errorTimers.current.delete(keyId);
          }, 320);
          errorTimers.current.set(keyId, errTimer);
        }
      }, KEYBOARD_BRIDGE_RELEASE_DELAY_MS);

      releaseTimers.current.set(keyId, timer);
    };

    window.addEventListener(KEYPRESS_EVENT, handleKeyPress);
    const relMap = releaseTimers.current;
    const errMap = errorTimers.current;
    return () => {
      window.removeEventListener(KEYPRESS_EVENT, handleKeyPress);
      relMap.forEach(clearTimeout);
      relMap.clear();
      errMap.forEach(clearTimeout);
      errMap.clear();
    };
  }, [keyLookup, pressKey, releaseKey, clearKeyError]);

  useEffect(() => {
    const handleTargetChange = (e: Event) => {
      const { code } = (e as CustomEvent<TargetChangeEventDetail>).detail;
      if (!keyLookup) return;
      const keyDef = code === ' '
        ? keyLookup['key-Space']
        : keyLookup[code];
      setTargetKey(keyDef?.id ?? null);
    };

    window.addEventListener(TARGET_CHANGE_EVENT, handleTargetChange);
    return () => window.removeEventListener(TARGET_CHANGE_EVENT, handleTargetChange);
  }, [keyLookup, setTargetKey]);

  useEffect(() => {
    return useTypingStore.subscribe(
      selectStatus,
      (status) => {
        if (status === 'idle' || status === 'countdown') {
          releaseTimers.current.forEach(clearTimeout);
          releaseTimers.current.clear();
          errorTimers.current.forEach(clearTimeout);
          errorTimers.current.clear();
          resetKeyStates();
        }
      },
    );
  }, [resetKeyStates]);

  useEffect(() => {
    return useTypingStore.subscribe(
      selectResults,
      (results) => {
        if (!results) return;
        // Convert weakKeyMap to heatmap data format
        const entries = Object.entries(results.weakKeyMap).map(([keyChar, stats]) => ({
          keyChar,
          errorRate:    stats.total > 0 ? stats.errors / stats.total : 0,
          avgLatencyMs: 0, // not tracked at this level; analytics API has EWMA
          sampleCount:  stats.total,
        }));
        setHeatmapData(entries);
      },
    );
  }, [setHeatmapData]);
}
