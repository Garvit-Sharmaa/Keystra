'use client';

import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';

export type CaretStyle     = 'line' | 'block' | 'underline';
export type TypingFontSize = 'sm' | 'md' | 'lg';
export type SoundPack      = 'off' | 'thock' | 'clicky' | 'soft';
export type KeyboardLayoutId = 'qwerty' | 'dvorak' | 'colemak';

interface SettingsState {
  caretStyle:       CaretStyle;
  fontSize:         TypingFontSize;
  soundPack:        SoundPack;
  keyboardLayout:   KeyboardLayoutId;
  showLiveWpm:      boolean;
  showLiveKeyboard: boolean;
  showFingerGuide:  boolean;

  setCaretStyle:       (v: CaretStyle) => void;
  setFontSize:         (v: TypingFontSize) => void;
  setSoundPack:        (v: SoundPack) => void;
  setKeyboardLayout:   (v: KeyboardLayoutId) => void;
  setShowLiveWpm:      (v: boolean) => void;
  setShowLiveKeyboard: (v: boolean) => void;
  setShowFingerGuide:  (v: boolean) => void;
  resetDefaults:       () => void;
}

const DEFAULTS = {
  caretStyle:       'line'   as CaretStyle,
  fontSize:         'md'     as TypingFontSize,
  soundPack:        'off'    as SoundPack,
  keyboardLayout:   'qwerty' as KeyboardLayoutId,
  showLiveWpm:      true,
  showLiveKeyboard: true,
  showFingerGuide:  true,
};

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set) => ({
      ...DEFAULTS,
      setCaretStyle:       (caretStyle)       => set({ caretStyle }),
      setFontSize:         (fontSize)         => set({ fontSize }),
      setSoundPack:        (soundPack)        => set({ soundPack }),
      setKeyboardLayout:   (keyboardLayout)   => set({ keyboardLayout }),
      setShowLiveWpm:      (showLiveWpm)      => set({ showLiveWpm }),
      setShowLiveKeyboard: (showLiveKeyboard) => set({ showLiveKeyboard }),
      setShowFingerGuide:  (showFingerGuide)  => set({ showFingerGuide }),
      resetDefaults:       ()                 => set(DEFAULTS),
    }),
    {
      name:    'keystra-settings',
      storage: createJSONStorage(() => localStorage),
    },
  ),
);
