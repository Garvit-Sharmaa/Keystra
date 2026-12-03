import { z } from 'zod';
import { ANTI_CHEAT } from '../constants/limits';

/** Payload the frontend sends on session completion */
export const SessionSubmitSchema = z.object({
  config: z.object({
    mode: z.enum(['time', 'words', 'quote', 'zen']),
    duration: z.number().int().min(0).max(86_400),  // 0 is valid in words/lesson mode
    wordCount: z.number().int().min(0).max(5_000),
    language: z.string().min(2).max(20),
    lessonId: z.string().min(1).max(100).optional(), // slug like 'lesson-01-home-core', not a UUID
    chapterId: z.string().min(1).max(20).optional(), // academy chapter id like '1.6'
    difficulty: z.enum(['easy', 'intermediate', 'professional']).optional(),
    timezone: z.string().min(1).max(64).optional(), // user IANA timezone e.g. 'Asia/Kolkata'
  }),
  results: z.object({
    wpm: z.number().min(0).max(ANTI_CHEAT.MAX_BELIEVABLE_WPM),
    rawWpm: z.number().min(0).max(ANTI_CHEAT.MAX_BELIEVABLE_WPM),
    accuracy: z.number().min(0).max(100),
    correctWords: z.number().int().min(0).max(32_767),
    totalWords: z.number().int().positive().max(32_767),
    correctChars: z.number().int().min(0).max(100_000),
    totalChars: z.number().int().positive().max(100_000),
    durationMs: z.number().min(1).max(ANTI_CHEAT.MAX_SESSION_DURATION_MS),
  }),
  keystrokeEvents: z.array(
    z.object({
      key: z.string().min(1).max(20),
      expectedKey: z.string().min(1).max(20),
      isCorrect: z.boolean(),
      latencyMs: z.number().min(0).max(ANTI_CHEAT.MAX_KEYSTROKE_LATENCY_MS),
      position: z.number().int().min(0),
      timestamp: z.number().min(0),
    })
  ).min(1).max(ANTI_CHEAT.MAX_KEYSTROKES_PER_SESSION),
});

export type SessionSubmitPayload = z.infer<typeof SessionSubmitSchema>;
