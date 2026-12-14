'use client';

import { create } from 'zustand';
import { subscribeWithSelector } from 'zustand/middleware';
import type { KeyboardLayout, KeyLookupMap } from '@keystra/shared';
import { buildKeyLookup } from '@keystra/shared';


/**
 * Priority-ordered visual states for a single key.
 * Rendered in ascending priority: idle < target < pressed < incorrect.
 */
export type KeyVisualPriority = 'idle' | 'target' | 'pressed' | 'incorrect';

/**
 * Numeric priority map — used by `resolveKeyPriority` to decide winner
 * when multiple state signals are active simultaneously.
 */
export const KEY_VISUAL_PRIORITY: Readonly<Record<KeyVisualPriority, number>> = {
  idle:      0,
  target:    1,
  pressed:   2,
  incorrect: 3,
} as const;

/**
 * Per-key visual state stored in Zustand.
 *
 * Timestamps instead of booleans:
 *   Framer Motion variants driven by timestamps allow the animation
 *   system to detect when a NEW press happened even if the key wasn't
 *   released between keystrokes (held modifier, rapid identical chars).
 */
export interface KeyVisualState {
  /**
   * Resolved display priority after applying the conflict-resolution rule.
   * The <Key /> component reads only this field for its visual variant.
   */
  priority: KeyVisualPriority;

  /**
   * performance.now() timestamp of the most recent key-down event.
   * Null when key is not pressed.
   * Used by Framer Motion as an animation trigger key (`key={pressedAt}`).
   */
  pressedAt: number | null;

  /**
   * performance.now() timestamp of the most recent incorrect press.
   * Null when no error. Drives shake / flash animation.
   * Preserved briefly after release so the error animation can complete.
   */
  errorAt: number | null;
}


/**
 * Per-key analytics data for the heatmap overlay.
 * Loaded from `/api/analytics/weak-keys` after session completion.
 */
export interface HeatmapKeyData {
  /** Fraction of presses that were incorrect (0–1) */
  errorRate: number;
  /** Exponentially-weighted moving average inter-key latency (ms) */
  avgLatencyMs: number;
  /** Total keystrokes sampled — used for confidence weighting */
  sampleCount: number;
}


export interface KeyboardVisualState {


  /** Currently active keyboard layout (null before layout is loaded) */
  layout: KeyboardLayout | null;

  /**
   * O(1) lookup map built from `layout`.
   * Keys: KeyDefinition.id AND KeyDefinition.code (both resolve to the same def).
   * Rebuilt only when `layout` changes (not on every keystroke).
   */
  keyLookup: KeyLookupMap | null;


  /**
   * Flat map: KeyDefinition.id → KeyVisualState.
   * Updated on every key-press/release from the bridge.
   * Fine-grained Zustand selectors ensure only affected <Key /> re-renders.
   */
  keyStates: Record<string, KeyVisualState>;

  /**
   * ID of the key the user must press next.
   * Derived from the typing engine's current character position.
   * Setting this clears the previous target and applies 'target' priority.
   */
  targetKeyId: string | null;


  /** Toggle heatmap color overlay on/off */
  heatmapEnabled: boolean;

  /**
   * Which dimension drives the heatmap colour scale.
   *   'accuracy' → errorRate (red = high error)
   *   'speed'    → avgLatencyMs (red = slow)
   */
  heatmapMode: 'accuracy' | 'speed';

  /**
   * Per-key analytics data.
   * Map: KeyDefinition.id → HeatmapKeyData.
   * Loaded once per session completion from the analytics API.
   */
  heatmapData: Record<string, HeatmapKeyData>;

  /** Raw logical weak-key entries kept so switching layouts (QWERTY/Dvorak/Colemak) re-indexes heatmapData */
  rawHeatmapEntries: Array<{ keyChar: string; errorRate: number; avgLatencyMs: number; sampleCount: number }>;


  /** Show finger-color coding on key backgrounds */
  showFingerColors: boolean;

  /** Show key labels (display / displayShift) inside SVG key bodies */
  showKeyLabels: boolean;


  /**
   * ID of the key currently under the cursor (heatmap mode only).
   * Null when nothing is hovered. Used by Keyboard.tsx to render the
   * HTML tooltip overlay that lives outside the SVG stacking context.
   */
  hoveredKeyId: string | null;


  /**
   * Load a keyboard layout and rebuild the lookup map.
   * Resets all key visual states.
   * Call once at app init or when user switches layout.
   */
  setLayout: (layout: KeyboardLayout) => void;

  /**
   * Set the next target key (the character the user must type).
   * Removes 'target' priority from the previous target key.
   * Applies 'target' priority to the new one (unless it's pressed/incorrect).
   */
  setTargetKey: (keyId: string | null) => void;

  /**
   * Register a key-down event from the typing bridge.
   *
   * Priority resolution (strict):
   *   isCorrect=false  → priority = 'incorrect'  (highest)
   *   isCorrect=true   → priority = 'pressed'
   *
   * Sets `pressedAt = performance.now()`.
   * Sets `errorAt   = performance.now()` when isCorrect=false.
   */
  pressKey: (keyId: string, isCorrect: boolean) => void;

  /**
   * Register a key-up event (or synthetic release after a timeout).
   * Reverts the key to 'target' if it is still the targetKeyId,
   * otherwise reverts to 'idle'.
   *
   * Does NOT clear `errorAt` immediately — the bridge should call
   * `clearKeyError(keyId)` after the error animation completes (~300ms).
   */
  releaseKey: (keyId: string) => void;

  /**
   * Clear the error animation state for a key after the animation completes.
   * Prevents stale error styling when the user corrects a mistake.
   */
  clearKeyError: (keyId: string) => void;

  /**
   * Reset all keyStates to idle and clear targetKeyId.
   * Called on session restart — does NOT affect layout or preferences.
   */
  resetKeyStates: () => void;

  /**
   * Batch-load heatmap data from the analytics API response.
   * Input: array of { keyChar, errorRate, avgLatencyMs, sampleCount }
   * The store normalizes to a Map keyed by KeyDefinition.id via keyLookup.
   */
  setHeatmapData: (
    data: Array<{ keyChar: string; errorRate: number; avgLatencyMs: number; sampleCount: number }>,
  ) => void;

  /** Toggle the heatmap overlay on/off */
  toggleHeatmap: () => void;

  /**
   * Atomically enable the heatmap AND set the dimension.
   * Convenience for dashboard — avoids two separate dispatches.
   */
  enableHeatmap: (mode: 'accuracy' | 'speed') => void;

  /** Switch heatmap dimension without toggling enabled state */
  setHeatmapMode: (mode: 'accuracy' | 'speed') => void;

  /** Toggle finger color coding */
  toggleFingerColors: () => void;

  /**
   * Set/clear the hovered key (heatmap mode only).
   * Called from Key.tsx onMouseEnter/onMouseLeave.
   */
  setHoveredKey: (keyId: string | null) => void;
}


const CHAR_TO_KEY_ID: Readonly<Record<string, string>> = {
  ' ': 'key-Space',
  '`': 'key-Backquote', '~': 'key-Backquote',
  '0': 'key-Digit0', ')': 'key-Digit0',
  '1': 'key-Digit1', '!': 'key-Digit1',
  '2': 'key-Digit2', '@': 'key-Digit2',
  '3': 'key-Digit3', '#': 'key-Digit3',
  '4': 'key-Digit4', '$': 'key-Digit4',
  '5': 'key-Digit5', '%': 'key-Digit5',
  '6': 'key-Digit6', '^': 'key-Digit6',
  '7': 'key-Digit7', '&': 'key-Digit7',
  '8': 'key-Digit8', '*': 'key-Digit8',
  '9': 'key-Digit9', '(': 'key-Digit9',
  '-': 'key-Minus', '_': 'key-Minus',
  '=': 'key-Equal', '+': 'key-Equal',
  '[': 'key-BracketLeft', '{': 'key-BracketLeft',
  ']': 'key-BracketRight', '}': 'key-BracketRight',
  '\\': 'key-Backslash', '|': 'key-Backslash',
  ';': 'key-Semicolon', ':': 'key-Semicolon',
  "'": 'key-Quote', '"': 'key-Quote',
  ',': 'key-Comma', '<': 'key-Comma',
  '.': 'key-Period', '>': 'key-Period',
  '/': 'key-Slash', '?': 'key-Slash',
};

function resolveHeatmapKeyId(
  keyChar: string,
  layout: KeyboardLayout | null,
  keyLookup: KeyLookupMap | null,
): string | null {
  if (!keyChar) return null;

  // Prefer active layout matching (handles Dvorak, Colemak, QWERTY accurately)
  if (layout) {
    if (keyChar === ' ') {
      const spaceKey = layout.keys.find((k) => k.code === 'Space' || k.id === 'key-Space');
      if (spaceKey) return spaceKey.id;
    }
    const lower = keyChar.toLowerCase();
    const matched = layout.keys.find(
      (k) =>
        (k.display && k.display.length === 1 && k.display.toLowerCase() === lower) ||
        (k.displayShift && k.displayShift === keyChar),
    );
    if (matched) return matched.id;
  }

  // Fallback before layout JSON finishes loading
  const mapped = CHAR_TO_KEY_ID[keyChar];
  if (mapped) {
    return keyLookup ? (keyLookup[mapped]?.id ?? mapped) : mapped;
  }
  if (/^[a-zA-Z]$/.test(keyChar)) {
    const id = `key-Key${keyChar.toUpperCase()}`;
    return keyLookup ? (keyLookup[id]?.id ?? id) : id;
  }
  const direct = `key-${keyChar}`;
  if (keyLookup?.[direct]) return keyLookup[direct].id;
  if (keyLookup?.[keyChar]) return keyLookup[keyChar].id;
  return null;
}

function buildHeatmapMap(
  data: Array<{ keyChar: string; errorRate: number; avgLatencyMs: number; sampleCount: number }>,
  layout: KeyboardLayout | null,
  keyLookup: KeyLookupMap | null,
): Record<string, HeatmapKeyData> {
  const heatmapData: Record<string, HeatmapKeyData> = {};
  for (const entry of data) {
    const keyId = resolveHeatmapKeyId(entry.keyChar, layout, keyLookup);
    if (!keyId) continue;

    const existing = heatmapData[keyId];
    if (existing) {
      const totalSamples = existing.sampleCount + entry.sampleCount;
      if (totalSamples > 0) {
        heatmapData[keyId] = {
          errorRate:
            (existing.errorRate * existing.sampleCount + entry.errorRate * entry.sampleCount) / totalSamples,
          avgLatencyMs:
            (existing.avgLatencyMs * existing.sampleCount + entry.avgLatencyMs * entry.sampleCount) / totalSamples,
          sampleCount: totalSamples,
        };
      }
    } else {
      heatmapData[keyId] = {
        errorRate:    entry.errorRate,
        avgLatencyMs: entry.avgLatencyMs,
        sampleCount:  entry.sampleCount,
      };
    }
  }
  return heatmapData;
}

const IDLE_KEY_STATE: KeyVisualState = {
  priority:  'idle',
  pressedAt: null,
  errorAt:   null,
};


/**
 * Resolve the correct KeyVisualPriority given the store's current state for a key.
 * Strictly enforces: incorrect (3) > pressed (2) > target (1) > idle (0).
 */
function resolveKeyPriority(
  keyId:       string,
  isPressed:   boolean,
  isCorrect:   boolean,
  targetKeyId: string | null,
): KeyVisualPriority {
  if (isPressed && !isCorrect) return 'incorrect';
  if (isPressed)               return 'pressed';
  if (keyId === targetKeyId)   return 'target';
  return 'idle';
}


export const useKeyboardStore = create<KeyboardVisualState>()(
  subscribeWithSelector((set, get) => ({

    layout:          null,
    keyLookup:       null,
    keyStates:       {},
    targetKeyId:     null,
    heatmapEnabled:  false,
    heatmapMode:     'accuracy',
    heatmapData:       {},
    rawHeatmapEntries: [],
    showFingerColors:true,
    showKeyLabels:   true,
    hoveredKeyId:    null,

    setLayout: (layout) => {
      const keyLookup = buildKeyLookup(layout);
      // Pre-populate keyStates with idle entries for all keys
      const keyStates: Record<string, KeyVisualState> = {};
      for (const key of layout.keys) {
        keyStates[key.id] = { ...IDLE_KEY_STATE };
      }
      const rawEntries = get().rawHeatmapEntries;
      const heatmapData = rawEntries.length > 0 ? buildHeatmapMap(rawEntries, layout, keyLookup) : get().heatmapData;
      set({ layout, keyLookup, keyStates, heatmapData, targetKeyId: null });
    },

    setTargetKey: (newTargetKeyId) => {
      const { targetKeyId: prevTargetKeyId } = get();

      set((s) => {
        const updated = { ...s.keyStates };

        // Revert previous target to idle (only if it's not pressed/incorrect)
        if (prevTargetKeyId && prevTargetKeyId !== newTargetKeyId) {
          const prev = updated[prevTargetKeyId];
          if (prev?.priority === 'target') {
            updated[prevTargetKeyId] = { ...prev, priority: 'idle' };
          }
        }

        // Apply target to new key (only if it's currently idle)
        if (newTargetKeyId) {
          const curr = updated[newTargetKeyId];
          if (!curr || curr.priority === 'idle') {
            updated[newTargetKeyId] = {
              ...(curr ?? IDLE_KEY_STATE),
              priority: 'target',
            };
          }
        }

        return { keyStates: updated, targetKeyId: newTargetKeyId };
      });
    },

    pressKey: (keyId, isCorrect) => {
      const now = performance.now();
      set((s) => {
        const priority = resolveKeyPriority(keyId, true, isCorrect, s.targetKeyId);
        return {
          keyStates: {
            ...s.keyStates,
            [keyId]: {
              priority,
              pressedAt: now,
              errorAt:   isCorrect ? (s.keyStates[keyId]?.errorAt ?? null) : now,
            },
          },
        };
      });
    },

    releaseKey: (keyId) => {
      set((s) => {
        const isTarget   = s.targetKeyId === keyId;
        const prevState  = s.keyStates[keyId];
        const priority   = isTarget ? 'target' : 'idle';
        return {
          keyStates: {
            ...s.keyStates,
            [keyId]: {
              priority,
              pressedAt: null,
              // Preserve errorAt so the animation can finish (bridge clears it)
              errorAt: prevState?.errorAt ?? null,
            },
          },
        };
      });
    },

    clearKeyError: (keyId) => {
      set((s) => {
        const prev = s.keyStates[keyId];
        if (!prev?.errorAt) return s; // nothing to clear
        return {
          keyStates: {
            ...s.keyStates,
            [keyId]: { ...prev, errorAt: null },
          },
        };
      });
    },

    resetKeyStates: () => {
      const { layout } = get();
      if (!layout) return;
      const keyStates: Record<string, KeyVisualState> = {};
      for (const key of layout.keys) {
        keyStates[key.id] = { ...IDLE_KEY_STATE };
      }
      set({ keyStates, targetKeyId: null });
    },

    setHeatmapData: (data) => {
      const { layout, keyLookup } = get();
      const heatmapData = buildHeatmapMap(data, layout, keyLookup);
      set({ heatmapData, rawHeatmapEntries: data });
    },

    toggleHeatmap:      () => set((s) => ({ heatmapEnabled:   !s.heatmapEnabled })),
    enableHeatmap:      (mode) => set({ heatmapEnabled: true,  heatmapMode: mode }),
    setHeatmapMode:     (mode) => set({ heatmapMode: mode }),
    toggleFingerColors: () => set((s) => ({ showFingerColors: !s.showFingerColors })),
    setHoveredKey:      (keyId) => set({ hoveredKeyId: keyId }),

  })),
);


/** Get a single key's visual state — stable reference if unchanged */
export const selectKeyState = (keyId: string) =>
  (s: KeyboardVisualState): KeyVisualState =>
    s.keyStates[keyId] ?? IDLE_KEY_STATE;

export const selectLayout           = (s: KeyboardVisualState) => s.layout;
export const selectKeyLookup        = (s: KeyboardVisualState) => s.keyLookup;
export const selectTargetKeyId      = (s: KeyboardVisualState) => s.targetKeyId;
export const selectHeatmapEnabled   = (s: KeyboardVisualState) => s.heatmapEnabled;
export const selectHeatmapMode      = (s: KeyboardVisualState) => s.heatmapMode;
export const selectHeatmapData      = (s: KeyboardVisualState) => s.heatmapData;
export const selectRawHeatmapEntries = (s: KeyboardVisualState) => s.rawHeatmapEntries;
export const selectShowFingerColors = (s: KeyboardVisualState) => s.showFingerColors;
export const selectShowKeyLabels    = (s: KeyboardVisualState) => s.showKeyLabels;
export const selectHoveredKeyId     = (s: KeyboardVisualState) => s.hoveredKeyId;
