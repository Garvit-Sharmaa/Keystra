
import { ANTI_CHEAT } from '@keystra/shared';
import type { SessionSubmitPayload, KeystrokeEvent } from '@keystra/shared';

export interface AntiCheatResult {
  passed:      boolean;
  flagReason?: string;
  /** 0-1 confidence that the session is legitimate */
  confidence:  number;
}

function mean(arr: number[]): number {
  return arr.reduce((a, b) => a + b, 0) / arr.length;
}

function stdDev(arr: number[], avg: number): number {
  const variance = arr.reduce((a, b) => a + (b - avg) ** 2, 0) / arr.length;
  return Math.sqrt(variance);
}

function checkWpmCeiling(wpm: number): AntiCheatResult | null {
  if (wpm > ANTI_CHEAT.MAX_BELIEVABLE_WPM) {
    return {
      passed:     false,
      flagReason: `wpm_exceeds_human_limit:${wpm}`,
      confidence: 0,
    };
  }
  return null;
}

function checkWpmMathAlignment(payload: SessionSubmitPayload['results']): AntiCheatResult | null {
  const { wpm, rawWpm, durationMs, correctChars, totalChars, accuracy } = payload;
  const elapsedMin = durationMs / 60_000;
  if (elapsedMin <= 0) {
    return { passed: false, flagReason: 'invalid_duration:0', confidence: 0 };
  }

  // Check reported accuracy against correctChars / totalChars
  if (totalChars > 0) {
    const computedAcc = (correctChars / totalChars) * 100;
    if (Math.abs(accuracy - computedAcc) > 15) {
      return {
        passed:     false,
        flagReason: `accuracy_mismatch:reported=${accuracy},computed=${computedAcc.toFixed(1)}`,
        confidence: 0,
      };
    }
  }

  // Check rawWpm vs totalChars (also closes the wpm===0 bypass)
  const expectedTotal = rawWpm * 5 * elapsedMin;
  if (expectedTotal >= 15) {
    const rawDev = Math.abs(totalChars - expectedTotal) / expectedTotal;
    if (rawDev > 0.35) {
      return {
        passed:     false,
        flagReason: `rawwpm_char_misalignment:dev=${rawDev.toFixed(2)},expected=${Math.round(expectedTotal)},got=${totalChars}`,
        confidence: Math.max(0, 1 - rawDev),
      };
    }
  }

  const expectedChars = wpm * 5 * elapsedMin;
  if (expectedChars < 15) return null;

  const deviation = Math.abs(correctChars - expectedChars) / expectedChars;
  if (deviation > 0.35) {
    return {
      passed:     false,
      flagReason: `wpm_char_misalignment:dev=${deviation.toFixed(2)},expected=${Math.round(expectedChars)},got=${correctChars}`,
      confidence: Math.max(0, 1 - deviation),
    };
  }
  return null;
}

function checkKeystrokeEventIntegrity(payload: SessionSubmitPayload): AntiCheatResult | null {
  const { results, keystrokeEvents } = payload;
  if (keystrokeEvents.length === 0) {
    return { passed: false, flagReason: 'missing_keystroke_events', confidence: 0 };
  }

  const eventCorrect = keystrokeEvents.filter((k) => k.isCorrect).length;
  // Verify claimed correctChars isn't wildly fabricated relative to actual keystroke events
  if (results.correctChars > Math.max(eventCorrect * 1.25, eventCorrect + 10)) {
    return {
      passed:     false,
      flagReason: `keystroke_count_mismatch:claimed=${results.correctChars},events=${eventCorrect}`,
      confidence: 0,
    };
  }

  return null;
}

// Human reaction time minimum is ~20 ms. Any keystroke faster than this
// (excluding index 0) indicates programmatic injection.
function checkImpossibleSpeed(
  keystrokeEvents: SessionSubmitPayload['keystrokeEvents'],
): AntiCheatResult | null {
  if (keystrokeEvents.length < 10) return null;

  // Skip only index 0 (first keystroke has latencyMs=0); keep subsequent 0ms entries!
  const latencies = keystrokeEvents.slice(1).map((k) => k.latencyMs);
  if (latencies.length === 0) return null;

  const tooFast = latencies.filter(
    (l) => l < ANTI_CHEAT.MIN_KEYSTROKE_INTERVAL_MS,
  ).length;

  const fraction = tooFast / latencies.length;
  if (fraction > 0.05) {
    return {
      passed:     false,
      flagReason: `impossible_speed:${(fraction * 100).toFixed(1)}%_keystrokes_under_${ANTI_CHEAT.MIN_KEYSTROKE_INTERVAL_MS}ms`,
      confidence: Math.max(0, 1 - fraction * 4),
    };
  }
  return null;
}

// Humans have natural rhythm variance. A bot with `setInterval` typing
// produces nearly uniform inter-key intervals.
function checkUniformRhythm(
  keystrokeEvents: SessionSubmitPayload['keystrokeEvents'],
): AntiCheatResult | null {
  if (keystrokeEvents.length < 20) return null;

  const latencies = keystrokeEvents.slice(1).map((k) => k.latencyMs);
  if (latencies.length < 15) return null;

  const avg = mean(latencies);
  const sd  = stdDev(latencies, avg);

  if (
    sd < ANTI_CHEAT.UNIFORM_RHYTHM_VARIANCE_THRESHOLD_MS &&
    avg < 200
  ) {
    return {
      passed:     false,
      flagReason: `bot_rhythm:stddev=${sd.toFixed(2)}ms,mean=${avg.toFixed(1)}ms`,
      confidence: 0.1,
    };
  }
  return null;
}

function checkDurationSanity(
  durationMs: number,
  totalChars:  number,
  events:      KeystrokeEvent[],
): AntiCheatResult | null {
  // Can't type 10+ chars in under 1 second
  if (durationMs < 1_000 && totalChars > 10) {
    return {
      passed:     false,
      flagReason: `impossible_duration:${durationMs}ms_for_${totalChars}_chars`,
      confidence: 0,
    };
  }
  // Session exceeds max allowed duration
  if (durationMs > ANTI_CHEAT.MAX_SESSION_DURATION_MS) {
    return {
      passed:     false,
      flagReason: `session_too_long:${Math.round(durationMs / 60000)}min`,
      confidence: 0.5,
    };
  }
  // Cross-check reported durationMs against actual keystroke timeline span to block XP duration inflation
  if (events.length >= 10) {
    const firstTs = events[0]!.timestamp;
    const lastTs  = events[events.length - 1]!.timestamp;
    const tsSpan  = Math.max(0, lastTs - firstTs);
    const latSum  = events.slice(1).reduce((s, e) => s + Math.max(0, e.latencyMs), 0);
    const observedSpan = Math.max(tsSpan, latSum);
    // Allow generous 2.5x + 20s grace for idle trailing time in timed mode, but catch gross inflation
    if (observedSpan > 0 && durationMs > observedSpan * 2.5 + 20_000) {
      return {
        passed:     false,
        flagReason: `duration_span_mismatch:reported=${durationMs}ms,observed=${observedSpan}ms`,
        confidence: 0.2,
      };
    }
  }
  return null;
}

export function validateSession(payload: SessionSubmitPayload): AntiCheatResult {
  const { results, keystrokeEvents } = payload;

  // Run all checks — stop at first hard failure
  const checks = [
    checkWpmCeiling(results.wpm),
    checkKeystrokeEventIntegrity(payload),
    checkWpmMathAlignment(results),
    checkImpossibleSpeed(keystrokeEvents),
    checkUniformRhythm(keystrokeEvents),
    checkDurationSanity(results.durationMs, results.totalChars, keystrokeEvents),
  ];

  for (const result of checks) {
    if (result !== null) return result;
  }

  // All checks passed
  return { passed: true, confidence: 1 };
}
