'use client';

import { useEffect, useRef } from 'react';
import {
  useTypingStore,
  selectStatus,
  selectResults,
  selectConfig,
  selectSubmitState,
  type SessionSubmitState,
} from '@/store/typingStore';
import { useUserStore, selectTokens } from '@/store/userStore';
import { useAnalyticsStore } from '@/store/analyticsStore';
import { sessionsApi, ApiError } from '@/lib/api';
import type { SessionSubmitPayload } from '@keystra/shared';

export type SubmitState = SessionSubmitState;

// Module-level ref to avoid re-submitting same session
const lastSubmittedResultsRef = { current: null as object | null };

export function useSessionSubmit(): SubmitState {
  const status         = useTypingStore(selectStatus);
  const results        = useTypingStore(selectResults);
  const config         = useTypingStore(selectConfig);
  const submitState    = useTypingStore(selectSubmitState);
  const setSubmitState = useTypingStore((s) => s.setSubmitState);
  const tokens         = useUserStore(selectTokens);
  const invalidate     = useAnalyticsStore((s) => s.invalidate);
  const prevStatusRef  = useRef(status);

  useEffect(() => {
    const wasRunning = prevStatusRef.current === 'running';
    prevStatusRef.current = status;

    if (status !== 'finished' || !results) return;
    if (!wasRunning) return; // Never submit stale guest/previous sessions already finished on mount
    if (lastSubmittedResultsRef.current === results) return;
    if (!tokens?.accessToken) return;

    // Guard: never submit sentinel CONFIG-ERROR or empty 0-char sessions
    const liveWords = useTypingStore.getState().words;
    if (
      liveWords[0] === 'CONFIG-ERROR' ||
      results.totalChars <= 0 ||
      results.keystrokeEvents.length === 0
    ) {
      return;
    }

    lastSubmittedResultsRef.current = results;
    setSubmitState({ status: 'submitting', xpGained: 0 });

    const lessonId = config.lessonId || undefined;

    // Attach Academy chapter metadata from URL when running an Academy session
    let chapterId: string | undefined;
    let difficulty: 'easy' | 'intermediate' | 'professional' | undefined;
    if (typeof window !== 'undefined') {
      const sp = new URLSearchParams(window.location.search);
      if (sp.get('isAcademy') === '1') {
        const ch = sp.get('chapterId')?.trim();
        const df = sp.get('difficulty');
        if (ch) chapterId = ch;
        if (df === 'easy' || df === 'intermediate' || df === 'professional') {
          difficulty = df;
        }
      }
    }

    let timezone: string | undefined;
    try {
      timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    } catch { /* ignore */ }

    const payload: SessionSubmitPayload = {
      config: {
        mode:      config.mode,
        duration:  Math.max(0, Math.round(config.duration)),
        wordCount: Math.max(0, Math.round(config.wordCount)),
        language:  config.language,
        ...(lessonId ? { lessonId } : {}),
        ...(chapterId ? { chapterId } : {}),
        ...(difficulty ? { difficulty } : {}),
        ...(timezone ? { timezone } : {}),
      },
      results: {
        wpm:          Math.max(0, Math.round(results.wpm)),
        rawWpm:       Math.max(0, Math.round(results.rawWpm)),
        accuracy:     Math.min(100, Math.max(0, Math.round(results.accuracy))),
        correctWords: Math.max(0, results.correctWords),
        totalWords:   Math.max(1, results.totalWords),
        correctChars: Math.max(0, results.correctChars),
        totalChars:   Math.max(1, results.totalChars),
        durationMs:   Math.max(1, Math.round(results.durationMs)),
      },
      keystrokeEvents: results.keystrokeEvents,
    };

    sessionsApi.submit(payload, tokens.accessToken)
      .then(({ xpGained, isFlagged, sessionId, unlockedAchievements, newXp, newRank }) => {
        // Ignore stale resolution if user already restarted into a new session
        if (useTypingStore.getState().results !== results) return;
        setSubmitState({
          status:    isFlagged ? 'flagged' : 'success',
          xpGained,
          sessionId,
          unlockedAchievements: unlockedAchievements ?? [],
        });
        if (newXp !== undefined || newRank !== undefined) {
          useUserStore.getState().updateUserProgress({ xp: newXp, rank: newRank });
        }
        invalidate();
      })
      .catch((err: ApiError | Error) => {
        if (useTypingStore.getState().results !== results) return;
        // Clear dedupe guard on error so user/retry can re-attempt if needed
        lastSubmittedResultsRef.current = null;
        setSubmitState({
          status: 'error',
          xpGained: 0,
          error: err.message,
        });
        console.error('Session submission failed:', err.message);
      });
  }, [status, results, tokens, config, invalidate, setSubmitState]);

  return submitState;
}
