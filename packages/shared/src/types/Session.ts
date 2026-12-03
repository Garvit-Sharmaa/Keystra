import type { KeystrokeEvent } from './Keystroke';

export type SessionStatus = 'idle' | 'countdown' | 'running' | 'finished';
export type SessionMode = 'time' | 'words' | 'quote' | 'zen';

export interface TypingSessionConfig {
  mode: SessionMode;
  /** Duration in seconds (time mode) */
  duration: number;
  /** Word count (words mode) */
  wordCount: number;
  language: string;
  lessonId?: string;
  allowedKeys?: string[];
  /** Client practice sub-mode (maps to standard DB modes on submit) */
  practiceKind?: 'standard' | 'quote' | 'code' | 'daily' | 'custom';
  punctuation?: boolean;
  numbers?: boolean;
}

/** Final computed results after a session ends */
export interface TypingResults {
  wpm: number;
  rawWpm: number;
  accuracy: number;
  correctWords: number;
  totalWords: number;
  correctChars: number;
  totalChars: number;
  /** Session wall-clock duration in ms */
  durationMs: number;
  keystrokeEvents: KeystrokeEvent[];
  /** Per-key error map: key char → { errors, total } */
  weakKeyMap: Record<string, { errors: number; total: number }>;
  /** Unique words mistyped during the session (for 1-click "Practice Missed Words") */
  missedWords?: string[];
}

/** Shape stored in typing_sessions table */
export interface TypingSession {
  id: string;
  userId: string;
  wpm: number;
  rawWpm: number;
  accuracy: number;
  durationMs: number;
  mode: SessionMode;
  language: string;
  lessonId?: string;
  completedAt: Date;
}

/** Live metrics, updated every 500 ms (not on every keystroke) */
export interface LiveTypingStats {
  wpm: number;
  rawWpm: number;
  accuracy: number;
  timeRemaining: number;
  wordProgress: number;
}
