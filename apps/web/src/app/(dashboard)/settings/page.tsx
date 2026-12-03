'use client';

import React from 'react';
import { Sliders, Volume2, Keyboard, RotateCcw } from 'lucide-react';
import {
  useSettingsStore,
  type CaretStyle,
  type TypingFontSize,
  type SoundPack,
  type KeyboardLayoutId,
} from '@/store/settingsStore';
import { playKeySound } from '@/lib/soundEngine';

export default function SettingsPage() {
  const {
    caretStyle, fontSize, soundPack, keyboardLayout,
    showLiveWpm, showLiveKeyboard, showFingerGuide,
    setCaretStyle, setFontSize, setSoundPack, setKeyboardLayout,
    setShowLiveWpm, setShowLiveKeyboard, setShowFingerGuide,
    resetDefaults,
  } = useSettingsStore();

  return (
    <div className="w-full max-w-2xl mx-auto px-4 py-10 flex flex-col gap-6 animate-fade-in">
      <div className="flex items-center justify-between">
        <div>
          <div className="flex items-center gap-2.5">
            <Sliders size={20} className="text-violet-light" />
            <h1 className="text-2xl font-semibold font-mono text-correct">Settings</h1>
          </div>
          <p className="text-xs font-mono text-muted mt-1">
            Customize your arena, sound feedback, and keyboard layout.
          </p>
        </div>

        <button
          type="button"
          onClick={resetDefaults}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-surface-3 text-xs font-mono text-muted hover:text-correct"
        >
          <RotateCcw size={12} /> Reset
        </button>
      </div>

      {/* Sound Pack */}
      <div className="rounded-2xl bg-surface-1 border border-surface-3 p-5 flex flex-col gap-3 shadow-card">
        <div className="flex items-center gap-2 font-mono text-sm font-semibold text-correct">
          <Volume2 size={15} className="text-violet-light" />
          Mechanical Switch Sound
        </div>
        <div className="grid grid-cols-4 gap-2">
          {(['off', 'thock', 'clicky', 'soft'] as SoundPack[]).map((pack) => (
            <button
              key={pack}
              type="button"
              onClick={() => {
                setSoundPack(pack);
                playKeySound(pack, true);
              }}
              className={`py-2 rounded-xl font-mono text-xs capitalize border transition-all ${
                soundPack === pack
                  ? 'bg-violet/20 border-violet/40 text-violet-light font-semibold'
                  : 'bg-surface border-surface-3 text-muted hover:text-correct'
              }`}
            >
              {pack}
            </button>
          ))}
        </div>
      </div>

      {/* Keyboard Layout */}
      <div className="rounded-2xl bg-surface-1 border border-surface-3 p-5 flex flex-col gap-3 shadow-card">
        <div className="flex items-center gap-2 font-mono text-sm font-semibold text-correct">
          <Keyboard size={15} className="text-violet-light" />
          Visual Keyboard Layout
        </div>
        <div className="grid grid-cols-3 gap-2">
          {(['qwerty', 'dvorak', 'colemak'] as KeyboardLayoutId[]).map((lay) => (
            <button
              key={lay}
              type="button"
              onClick={() => setKeyboardLayout(lay)}
              className={`py-2 rounded-xl font-mono text-xs uppercase border transition-all ${
                keyboardLayout === lay
                  ? 'bg-violet/20 border-violet/40 text-violet-light font-semibold'
                  : 'bg-surface border-surface-3 text-muted hover:text-correct'
              }`}
            >
              {lay}
            </button>
          ))}
        </div>
      </div>

      {/* Caret Style & Font Size */}
      <div className="rounded-2xl bg-surface-1 border border-surface-3 p-5 flex flex-col gap-5 shadow-card">
        <div className="flex flex-col gap-2">
          <span className="font-mono text-xs font-semibold text-correct">Caret Style</span>
          <div className="grid grid-cols-3 gap-2">
            {(['line', 'block', 'underline'] as CaretStyle[]).map((style) => (
              <button
                key={style}
                type="button"
                onClick={() => setCaretStyle(style)}
                className={`py-2 rounded-xl font-mono text-xs capitalize border transition-all ${
                  caretStyle === style
                    ? 'bg-violet/20 border-violet/40 text-violet-light font-semibold'
                    : 'bg-surface border-surface-3 text-muted hover:text-correct'
                }`}
              >
                {style}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <span className="font-mono text-xs font-semibold text-correct">Word Display Size</span>
          <div className="grid grid-cols-3 gap-2">
            {([
              { id: 'sm', label: 'Small' },
              { id: 'md', label: 'Medium' },
              { id: 'lg', label: 'Large' },
            ] as { id: TypingFontSize; label: string }[]).map(({ id, label }) => (
              <button
                key={id}
                type="button"
                onClick={() => setFontSize(id)}
                className={`py-2 rounded-xl font-mono text-xs border transition-all ${
                  fontSize === id
                    ? 'bg-violet/20 border-violet/40 text-violet-light font-semibold'
                    : 'bg-surface border-surface-3 text-muted hover:text-correct'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Visibility Toggles */}
      <div className="rounded-2xl bg-surface-1 border border-surface-3 p-5 flex flex-col gap-3 shadow-card">
        {([
          { label: 'Show Live WPM & Accuracy', checked: showLiveWpm,      onChange: setShowLiveWpm },
          { label: 'Show Live Ghost Keyboard', checked: showLiveKeyboard, onChange: setShowLiveKeyboard },
          { label: 'Show Finger & Shift Guide',checked: showFingerGuide,  onChange: setShowFingerGuide },
        ]).map((row) => (
          <label key={row.label} className="flex items-center justify-between py-1 cursor-pointer">
            <span className="font-mono text-xs text-correct">{row.label}</span>
            <input
              type="checkbox"
              checked={row.checked}
              onChange={(e) => row.onChange(e.target.checked)}
              className="w-4 h-4 accent-violet cursor-pointer"
            />
          </label>
        ))}
      </div>
    </div>
  );
}
