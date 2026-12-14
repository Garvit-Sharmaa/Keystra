import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ACADEMY_CURRICULUM_TEMPLATES,
  isChapterUnlocked,
  isLessonConfigUnlocked,
  getRankForXp,
  getNextRank,
  xpToNextRank,
  calculateSessionXp,
  AdaptiveTextGenerator,
  type SessionSubmitPayload,
} from '@keystra/shared';

import { validateSession } from '../src/utils/antiCheat';
import { getLessonById } from '../src/services/lesson/curriculum';
import { generateSessionPayload } from '../src/services/lesson/generationEngine';
import { MASTER_DICTIONARY } from '../src/data/dictionary';
import { createOAuthExchangeCode, consumeOAuthExchangeCode } from '../src/modules/auth/oauthCodeStore';
import { createRaceRoom, createRaceRoomWithAuth, joinRaceRoom, updateRaceProgress } from '../src/modules/race/race.service';
import { calculateArcadeXp, calculateArcadeRank } from '../src/modules/arcade/arcade.service';

// ── 1. Anti-Cheat Suite ──────────────────────────────────────────────────────

function makeHumanEvents(count: number) {
  let ts = 0;
  return Array.from({ length: count }, (_, i) => {
    const latency = i === 0 ? 0 : 95 + ((i * 37) % 65); // natural human 95-160ms variance
    ts += latency;
    return {
      key: 'a',
      expectedKey: 'a',
      isCorrect: true,
      latencyMs: latency,
      position: i,
      timestamp: ts,
    };
  });
}

test('antiCheat: accepts legitimate human typing session', () => {
  const events = makeHumanEvents(50);
  const durationMs = events[events.length - 1]!.timestamp;
  const wpm = Math.round((50 / 5) / (durationMs / 60_000));
  const payload: SessionSubmitPayload = {
    config: { mode: 'words', duration: 0, wordCount: 10, language: 'english' },
    results: {
      wpm,
      rawWpm: wpm,
      accuracy: 100,
      correctWords: 10,
      totalWords: 10,
      correctChars: 50,
      totalChars: 50,
      durationMs,
    },
    keystrokeEvents: events,
  };
  const res = validateSession(payload);
  assert.equal(res.passed, true);
  assert.equal(res.confidence, 1);
});

test('antiCheat: catches all-0ms latency bot payload (no NaN bypass)', () => {
  const events = Array.from({ length: 30 }, (_, i) => ({
    key: 'a',
    expectedKey: 'a',
    isCorrect: true,
    latencyMs: 0,
    position: i,
    timestamp: i,
  }));
  const payload: SessionSubmitPayload = {
    config: { mode: 'words', duration: 0, wordCount: 6, language: 'english' },
    results: {
      wpm: 120,
      rawWpm: 120,
      accuracy: 100,
      correctWords: 6,
      totalWords: 6,
      correctChars: 30,
      totalChars: 30,
      durationMs: 3000,
    },
    keystrokeEvents: events,
  };
  const res = validateSession(payload);
  assert.equal(res.passed, false);
  assert.match(res.flagReason ?? '', /impossible_speed/);
});

test('antiCheat: catches uniform bot rhythm (stdDev < 5ms)', () => {
  const events = Array.from({ length: 30 }, (_, i) => ({
    key: 'a',
    expectedKey: 'a',
    isCorrect: true,
    latencyMs: i === 0 ? 0 : 100,
    position: i,
    timestamp: i * 100,
  }));
  const payload: SessionSubmitPayload = {
    config: { mode: 'words', duration: 0, wordCount: 6, language: 'english' },
    results: {
      wpm: 120,
      rawWpm: 120,
      accuracy: 100,
      correctWords: 6,
      totalWords: 6,
      correctChars: 30,
      totalChars: 30,
      durationMs: 3000,
    },
    keystrokeEvents: events,
  };
  const res = validateSession(payload);
  assert.equal(res.passed, false);
  assert.match(res.flagReason ?? '', /bot_rhythm/);
});

test('antiCheat: catches fabricated accuracy mismatch', () => {
  const events = makeHumanEvents(30);
  const payload: SessionSubmitPayload = {
    config: { mode: 'words', duration: 0, wordCount: 6, language: 'english' },
    results: {
      wpm: 40,
      rawWpm: 80,
      accuracy: 100, // claimed 100%, actual 15/30 = 50%
      correctWords: 3,
      totalWords: 6,
      correctChars: 15,
      totalChars: 30,
      durationMs: 4500,
    },
    keystrokeEvents: events,
  };
  const res = validateSession(payload);
  assert.equal(res.passed, false);
  assert.match(res.flagReason ?? '', /accuracy_mismatch/);
});

// ── 2. Lesson Generation Suite ───────────────────────────────────────────────

test('generationEngine: Lesson 1 strictly uses allowed keys and covers j or ;', () => {
  const cfg = getLessonById('lesson-01-home-core')!;
  const res = generateSessionPayload({ config: cfg, dictionary: [...MASTER_DICTIONARY] });
  assert.ok(res.words.length >= 20);
  const allowed = new Set([...cfg.allowedKeys.map((k) => k.toLowerCase()), ' ']);
  for (const ch of res.text.toLowerCase()) {
    assert.ok(allowed.has(ch), `Unexpected char "${ch}" in Lesson 1`);
  }
  assert.ok(res.text.includes('j') || res.text.includes(';'), 'Lesson 1 should include j or ;');
});

test('generationEngine: Lesson 11 (Numbers) generates digits', () => {
  const cfg = getLessonById('lesson-11-numbers')!;
  const res = generateSessionPayload({ config: cfg, dictionary: [...MASTER_DICTIONARY] });
  assert.match(res.text, /\d/, 'Lesson 11 must contain numeric digits');
});

test('generationEngine: Lesson 12 (Shift) generates capitalized words', () => {
  const cfg = getLessonById('lesson-12-shift')!;
  const res = generateSessionPayload({ config: cfg, dictionary: [...MASTER_DICTIONARY] });
  assert.match(res.text, /[A-Z]/, 'Lesson 12 must contain uppercase letters');
});

test('generationEngine: Lesson 13 (Symbols) generates symbols', () => {
  const cfg = getLessonById('lesson-13-symbols')!;
  const res = generateSessionPayload({ config: cfg, dictionary: [...MASTER_DICTIONARY] });
  assert.match(res.text, /[!@#$%^&*()_+[\]{};:'",.<>/?\\|-]/, 'Lesson 13 must contain symbols');
});

test('generationEngine: Lesson 15 respects full 50-word length', () => {
  const cfg = getLessonById('lesson-15-grandmaster')!;
  const res = generateSessionPayload({ config: cfg, dictionary: [...MASTER_DICTIONARY] });
  assert.equal(res.words.length, 50);
});

// ── 3. Unified Curriculum Progression Suite ──────────────────────────────────

test('curriculum: fresh user unlocks Lesson 1 (including boss config) and locks Lesson 2+', () => {
  const empty = new Set<string>();
  assert.equal(isChapterUnlocked('1.0', empty), true);
  assert.equal(isChapterUnlocked('1.6', empty), true);
  assert.equal(isChapterUnlocked('2.0', empty), false);
  assert.equal(isLessonConfigUnlocked('lesson-01-home-core', empty), true);
  assert.equal(isLessonConfigUnlocked('lesson-02-home-reaches', empty), true);
  assert.equal(isLessonConfigUnlocked('lesson-11-numbers', empty), false);
});

test('curriculum: completing Lessons 1–3 unlocks Lesson 4 (lesson-11-numbers, no deadlock)', () => {
  const doneL1to3 = new Set(
    ACADEMY_CURRICULUM_TEMPLATES.slice(0, 3).flatMap((l) => l.chapters.map((c) => c.id)),
  );
  assert.equal(isChapterUnlocked('4.0', doneL1to3), true);
  assert.equal(isLessonConfigUnlocked('lesson-11-numbers', doneL1to3), true);
  assert.equal(isChapterUnlocked('5.0', doneL1to3), false);
});

// ── 4. Shared Ranks, XP & AdaptiveTextGenerator ──────────────────────────────

test('ranks & xp: handles boundaries, unknown rank, and clamping', () => {
  assert.equal(getRankForXp(0), 'bronze');
  assert.equal(getRankForXp(15_000), 'diamond');
  assert.equal(getRankForXp(150_000), 'legend');
  assert.equal(getNextRank('legend'), null);
  assert.equal(getNextRank('Level 1' as any), null);
  assert.equal(xpToNextRank(999_999, 'bronze'), 0);
  assert.equal(calculateSessionXp({ wpm: -10, accuracy: 50, durationMs: 60_000, mode: 'time' }), 0);
});

test('AdaptiveTextGenerator: normalizes uppercase weakKeys', () => {
  const dict = ['aaaa', 'bbbb', 'cccc', 'quiz'];
  const drill = AdaptiveTextGenerator.generateAdaptiveDrill(dict, ['Q'], 40);
  const quizCount = drill.filter((w) => w === 'quiz').length;
  assert.ok(quizCount > 10, `Expected strong weighting for uppercase weak key Q, got ${quizCount}/40`);
});

// ── 5. OAuth Single-Use Code & Multiplayer Race Service ──────────────────────

test('oauthCodeStore: code is single-use', () => {
  const code = createOAuthExchangeCode({
    accessToken: 'a',
    refreshToken: 'r',
    expiresIn: 900,
    userId: 'u1',
  });
  const first = consumeOAuthExchangeCode(code);
  const second = consumeOAuthExchangeCode(code);
  assert.equal(first?.userId, 'u1');
  assert.equal(second, null);
});

test('race.service: room lifecycle tracks players and finish order', () => {
  const room = createRaceRoom({ id: 'p1', username: 'Alice' }, 20);
  assert.equal(room.players.length, 1);
  const joined = joinRaceRoom(room.code, { id: 'p2', username: 'Bob' })!;
  assert.equal(joined.players.length, 2);

  const after1 = updateRaceProgress(room.code, 'p2', { progress: 100, wpm: 95, accuracy: 99, finished: true })!;
  const bob = after1.players.find((p) => p.id === 'p2')!;
  assert.equal(bob.finished, true);
  assert.equal(bob.finishOrder, 1);
});

// ── 6. Arcade Scoring & XP Engine ────────────────────────────────────────────

test('arcade.service: calculateArcadeXp rewards completion, scales with difficulty, and rejects low accuracy', () => {
  assert.equal(
    calculateArcadeXp({ difficulty: 'normal', score: 5000, stageReached: 3, completed: false, accuracy: 40 }),
    0,
  );
  const easyClear = calculateArcadeXp({ difficulty: 'easy', score: 12000, stageReached: 5, completed: true, accuracy: 97 });
  const insaneClear = calculateArcadeXp({ difficulty: 'insane', score: 12000, stageReached: 5, completed: true, accuracy: 97 });
  assert.ok(easyClear > 0 && easyClear <= 350);
  assert.ok(insaneClear > easyClear, `Expected insane XP (${insaneClear}) > easy XP (${easyClear})`);
  assert.ok(insaneClear <= 350, 'XP should be capped at 350');
});

// ── 7. Full-Stack Audit Regression Tests ─────────────────────────────────────

test('antiCheat: catches duration inflation mismatch against keystroke span', () => {
  const events = makeHumanEvents(25);
  const realSpan = events[events.length - 1]!.timestamp;
  const inflatedDurationMs = realSpan * 6 + 60_000; // massively inflated for XP
  const wpm = Math.round((25 / 5) / (inflatedDurationMs / 60_000));
  const payload: SessionSubmitPayload = {
    config: { mode: 'words', duration: 0, wordCount: 5, language: 'english' },
    results: {
      wpm,
      rawWpm: wpm,
      accuracy: 100,
      correctWords: 5,
      totalWords: 5,
      correctChars: 25,
      totalChars: 25,
      durationMs: inflatedDurationMs,
    },
    keystrokeEvents: events,
  };
  const res = validateSession(payload);
  assert.equal(res.passed, false);
  assert.match(res.flagReason ?? '', /duration_span_mismatch/);
});

test('generationEngine: lesson-10-mastery with weak digit/capital keys does not inject number tokens', () => {
  const cfg = getLessonById('lesson-10-mastery')!;
  const res = generateSessionPayload({
    config: { ...cfg, targetKeys: ['9', 'A', 'q'] },
    dictionary: [...MASTER_DICTIONARY],
    weakKeyChars: ['9', 'A', 'q'],
  });
  const hasDigits = res.words.some((w) => /[0-9]/.test(w));
  assert.equal(hasDigits, false, `lesson-10-mastery should never inject number tokens, got: ${res.text}`);
});

test('arcade.service: calculateArcadeRank computes authoritative ranks for both games', () => {
  assert.equal(
    calculateArcadeRank({ gameId: 'terminal-breach', completed: true, stageReached: 5, accuracy: 97, metadata: { traceRemaining: 50 } }),
    'S+',
  );
  assert.equal(
    calculateArcadeRank({ gameId: 'terminal-breach', completed: false, stageReached: 2, accuracy: 99, metadata: { traceRemaining: 0 } }),
    'C',
  );
  assert.equal(
    calculateArcadeRank({ gameId: 'cadence', completed: true, stageReached: 3, accuracy: 96, metadata: { rhythmScore: 95 } }),
    'S+',
  );
});

test('race.service: enforces opaque IDs, playerToken auth, and racing status guard', () => {
  const { room, player } = createRaceRoomWithAuth({ username: 'HostPlayer' }, 20);
  assert.ok(player.id.startsWith('racer_'));
  assert.ok(player.token.length >= 16);

  // Progress update rejected while room is still 'waiting' when requireRacing is set
  assert.throws(
    () =>
      updateRaceProgress(
        room.code,
        player.id,
        { progress: 50, wpm: 80, accuracy: 98 },
        { playerToken: player.token, requireRacing: true },
      ),
    /RACE_NOT_ACTIVE|not currently active/i,
  );

  // Wrong playerToken rejected with FORBIDDEN
  assert.throws(
    () =>
      updateRaceProgress(
        room.code,
        player.id,
        { progress: 50, wpm: 80, accuracy: 98 },
        { playerToken: 'wrong-token' },
      ),
    /Invalid player token|FORBIDDEN/i,
  );
});
