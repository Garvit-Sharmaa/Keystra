'use client';
/**
 * InputCapture — invisible input that captures all keystrokes.
 *
 * This is a plain <input> element that is visually hidden (not display:none —
 * display:none prevents focus). It receives all keyboard events and forwards
 * them to the engine handler via onKeyDown.
 *
 * Paste is blocked server-side by anti-cheat AND client-side here.
 */

import React, { useRef } from 'react';

interface InputCaptureProps {
  inputRef:     React.RefObject<HTMLInputElement>;
  onKeyDown:    (e: React.KeyboardEvent<HTMLInputElement>) => void;
  onTextInput?: (text: string) => void;
  onFocusChange?: (focused: boolean) => void;
  disabled?:    boolean;
}

const InputCapture = React.memo(function InputCapture({
  inputRef,
  onKeyDown,
  onTextInput,
  onFocusChange,
  disabled = false,
}: InputCaptureProps) {
  const composingRef      = useRef(false);
  const handledKeyDownRef = useRef(false);

  return (
    <input
      ref={inputRef}
      id="typing-input-capture"
      className="typing-input-capture"
      type="text"
      inputMode="text"
      onKeyDown={(e) => {
        // Ignore IME composition keys until compositionend commits them
        if (composingRef.current || e.key === 'Process' || e.key === 'Unidentified') {
          handledKeyDownRef.current = false;
          return;
        }
        handledKeyDownRef.current = e.key.length === 1 || e.key === 'Backspace' || e.key === ' ';
        onKeyDown(e);
        // Clear flag after the synchronous event turn so prevented desktop keystrokes
        // never swallow a subsequent virtual-keyboard / dictation onChange event
        if (handledKeyDownRef.current) {
          queueMicrotask(() => { handledKeyDownRef.current = false; });
        }
      }}
      onCompositionStart={() => { composingRef.current = true; }}
      onCompositionEnd={(e) => {
        composingRef.current = false;
        const text = e.data;
        if (text && onTextInput) onTextInput(text);
        if (inputRef.current) inputRef.current.value = '';
      }}
      onChange={(e) => {
        // Mobile soft keyboards & IME fallback when keyDown didn't deliver printable key
        if (composingRef.current) return;
        const alreadyHandled = handledKeyDownRef.current;
        handledKeyDownRef.current = false;
        const val = e.target.value;
        e.target.value = '';
        if (alreadyHandled) return;
        if (val && onTextInput) {
          onTextInput(val);
        }
      }}
      onFocus={() => onFocusChange?.(true)}
      onBlur={() => onFocusChange?.(false)}
      onPaste={(e) => e.preventDefault()}
      onCopy={(e) => e.preventDefault()}
      onCut={(e) => e.preventDefault()}
      onContextMenu={(e) => e.preventDefault()}
      defaultValue=""
      autoComplete="off"
      autoCorrect="off"
      autoCapitalize="off"
      spellCheck={false}
      disabled={disabled}
      tabIndex={0}
      aria-label="Typing input — start typing to begin"
      aria-hidden="false"
    />
  );
});

InputCapture.displayName = 'InputCapture';
export default InputCapture;
