
import type { LessonConfig, FilteredWordSet, WordScore } from '@keystra/shared';
import { buildFilteredWordSet } from './wordFilter';
import { NUMBER_TOKENS, CAPITALIZED_WORDS, SYMBOL_TOKENS } from '../../data/dictionary';

const DEFAULT_WORD_COUNT        = 25;
const MIN_WORD_COUNT            = 20;
const MAX_WORD_COUNT            = 50;
const MAX_CONSECUTIVE_SAME_HAND = 2;    // max same-hand-dominant words in a row
const MIN_REPEAT_GAP            = 2;    // words between re-use of same word

const WEIGHT_TARGET = 0.40;
const WEIGHT_WEAK   = 0.25;
// WEIGHT_FILL = 1 - WEIGHT_TARGET - WEIGHT_WEAK = 0.35

export interface GenerationResult {
  /** Space-joined word string — ready to set as the session text */
  text:           string;
  words:          string[];
  /** IDs of target keys that appear in the generated text */
  targetKeysCovered: string[];
  /** IDs of weak keys that appear in the generated text */
  weakKeysCovered:   string[];
  lessonId:       string;
}

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

// A quick proxy based on whether more chars are left-hand or right-hand.
// Used for the MAX_CONSECUTIVE_SAME_HAND constraint.
const LEFT_HAND_CHARS  = new Set('qwertasdfgzxcvb');
const RIGHT_HAND_CHARS = new Set('yuiophjklnm');

function dominantHand(word: string): 'L' | 'R' | 'N' {
  let l = 0, r = 0;
  for (const c of word.toLowerCase()) {
    if (LEFT_HAND_CHARS.has(c))  l++;
    if (RIGHT_HAND_CHARS.has(c)) r++;
  }
  if (l === r || (l === 0 && r === 0)) return 'N';
  return l > r ? 'L' : 'R';
}

function buildPools(
  wordScores:   WordScore[],
  targetKeys:   string[],
  weakKeyChars: string[],
): { target: WordScore[]; weak: WordScore[]; fill: WordScore[] } {
  const targetSet = new Set(targetKeys.map((k) => k.toLowerCase()));
  const weakSet   = new Set(weakKeyChars.map((k) => k.toLowerCase()));

  const target: WordScore[] = [];
  const weak:   WordScore[] = [];
  const fill:   WordScore[] = [];

  for (const ws of wordScores) {
    const lower = ws.word.toLowerCase();
    const hasTarget = [...lower].some((c) => targetSet.has(c));
    const hasWeak   = [...lower].some((c) => weakSet.has(c));

    if (hasTarget)       target.push(ws);
    else if (hasWeak)    weak.push(ws);
    else                 fill.push(ws);
  }

  return { target, weak, fill };
}

// Ensures we exhaust each pool before repeating.
class ShuffleBag {
  private bag:     WordScore[];
  private used:    WordScore[] = [];
  private fallback: WordScore[];

  constructor(primary: WordScore[], fallback: WordScore[] = []) {
    this.bag      = shuffle(primary);
    this.fallback = shuffle(fallback);
  }

  draw(): WordScore | null {
    if (this.bag.length === 0) {
      if (this.fallback.length > 0) {
        // Refill from fallback
        this.bag = shuffle(this.fallback);
      } else if (this.used.length > 0) {
        // Refill from used (re-shuffle)
        this.bag  = shuffle(this.used);
        this.used = [];
      } else {
        return null;
      }
    }
    const item = this.bag.pop()!;
    this.used.push(item);
    return item;
  }

  get size() { return this.bag.length + this.used.length; }
}


/**
 * Generate an adaptive session text from a pre-built FilteredWordSet.
 *
 * @param config        - LessonConfig for this lesson.
 * @param filteredSet   - Output of buildFilteredWordSet() (may be cached).
 * @param weakKeyChars  - User's weak key characters from analytics
 *                        (e.g. ['a', 'p', 'z']). Pass [] for new users.
 * @returns             GenerationResult with the assembled text.
 */
export function generateSessionText(
  config:       LessonConfig,
  filteredSet:  FilteredWordSet,
  weakKeyChars: string[] = [],
): GenerationResult {
  const wordCount = Math.min(
    MAX_WORD_COUNT,
    Math.max(MIN_WORD_COUNT, config.wordCount ?? DEFAULT_WORD_COUNT),
  );

  const { target, weak, fill } = buildPools(
    filteredSet.words,
    config.targetKeys,
    weakKeyChars,
  );

  // Respect config.targetKeyFrequency when provided
  const targetWeight = Math.min(0.75, Math.max(0.2, config.targetKeyFrequency ?? WEIGHT_TARGET));
  const weakWeight   = Math.min(1 - targetWeight, WEIGHT_WEAK);
  const targetSlots  = Math.round(wordCount * targetWeight);
  const weakSlots    = Math.round(wordCount * weakWeight);
  const fillSlots    = Math.max(0, wordCount - targetSlots - weakSlots);

  // Bags — weak bag falls back to target if weak pool is empty
  const targetBag = new ShuffleBag(target, fill);
  const weakBag   = new ShuffleBag(weak.length > 0 ? weak : target, fill);
  const fillBag   = new ShuffleBag(fill, target);

  // Build ordered plan: [T, T, W, F, T, W, F, ...] interleaved
  type PoolLabel = 'T' | 'W' | 'F';
  const plan: PoolLabel[] = [];
  for (let i = 0; i < wordCount; i++) {
    if (i < targetSlots)                       plan.push('T');
    else if (i < targetSlots + weakSlots)      plan.push('W');
    else                                       plan.push('F');
  }
  // Interleave rather than grouping (sort: T,W,F,T,W,F...)
  const interleaved: PoolLabel[] = [];
  let ti = 0, wi = 0, fi = 0;
  const tArr = plan.filter((p) => p === 'T');
  const wArr = plan.filter((p) => p === 'W');
  const fArr = plan.filter((p) => p === 'F');
  while (ti < tArr.length || wi < wArr.length || fi < fArr.length) {
    if (ti < tArr.length) { interleaved.push('T'); ti++; }
    if (wi < wArr.length) { interleaved.push('W'); wi++; }
    if (fi < fArr.length) { interleaved.push('F'); fi++; }
  }

  const result:     string[]    = [];
  const recentWords = new Set<string>(); // for MIN_REPEAT_GAP tracking
  const recentQueue: string[]   = [];
  let sameHandCount = 0;
  let lastHand: 'L' | 'R' | 'N' = 'N';

  const getBag = (label: PoolLabel) =>
    label === 'T' ? targetBag : label === 'W' ? weakBag : fillBag;

  for (const label of interleaved) {
    if (result.length >= wordCount) break;

    let candidate: WordScore | null = null;
    const bag = getBag(label);

    // Attempt up to 5 times to satisfy constraints
    for (let attempt = 0; attempt < 5; attempt++) {
      const drawn = bag.draw();
      if (!drawn) break;

      const hand = dominantHand(drawn.word);

      // Repeat-gap constraint
      if (recentWords.has(drawn.word)) continue;

      // Same-hand consecutive constraint
      if (
        hand !== 'N' &&
        hand === lastHand &&
        sameHandCount >= MAX_CONSECUTIVE_SAME_HAND
      ) {
        // Put it back conceptually (we can't with ShuffleBag, but try next)
        continue;
      }

      candidate     = drawn;
      sameHandCount = (hand !== 'N' && hand === lastHand) ? sameHandCount + 1 : 1;
      lastHand      = hand;
      break;
    }

    if (!candidate) {
      // Fallback: take anything from fillBag
      candidate = fillBag.draw();
    }
    if (!candidate) continue;

    result.push(candidate.word);

    // Track recent words
    recentQueue.push(candidate.word);
    recentWords.add(candidate.word);
    if (recentQueue.length > MIN_REPEAT_GAP) {
      const oldest = recentQueue.shift()!;
      recentWords.delete(oldest);
    }
  }

  // Enhance specialized lessons (Numbers, Shift Mastery, Advanced Symbols) with real target tokens
  const isNumberLesson = config.id === 'lesson-11-numbers' || config.targetKeys.some((k) => /^[0-9]$/.test(k));
  const isShiftLesson  = config.id === 'lesson-12-shift'   || config.targetKeys.some((k) => /^[A-Z]$/.test(k));
  const isSymbolLesson = config.id === 'lesson-13-symbols' || config.targetKeys.some((k) => /[!@#$%^&*()_+[\]{};:'",.<>/?\\|-]/.test(k) && config.id.includes('symbol'));

  if (isNumberLesson) {
    const nums = shuffle([...NUMBER_TOKENS]);
    for (let i = 0; i < result.length; i++) {
      if (i % 2 === 0) result[i] = nums[i % nums.length]!;
    }
  } else if (isShiftLesson) {
    const caps = shuffle([...CAPITALIZED_WORDS]);
    for (let i = 0; i < result.length; i++) {
      if (i % 2 === 0) {
        result[i] = caps[i % caps.length]!;
      } else if (result[i] && result[i].length > 0 && i % 3 === 1) {
        result[i] = result[i][0].toUpperCase() + result[i].slice(1);
      }
    }
  } else if (isSymbolLesson) {
    const syms = shuffle([...SYMBOL_TOKENS]);
    for (let i = 0; i < result.length; i++) {
      if (i % 2 === 0) result[i] = syms[i % syms.length]!;
    }
  }

  const joined = result.join(' ');
  const targetKeysCovered = config.targetKeys.filter((k) =>
    joined.includes(k) || joined.toLowerCase().includes(k.toLowerCase()),
  );
  const weakKeysCovered = weakKeyChars.filter((k) =>
    joined.includes(k.toLowerCase()),
  );

  return {
    text:    joined,
    words:   result,
    targetKeysCovered,
    weakKeysCovered,
    lessonId: config.id,
  };
}


export interface GeneratePayloadInput {
  config:        LessonConfig;
  dictionary:    string[];
  weakKeyChars?: string[];
}

/**
 * Full pipeline: filter dictionary → score → generate text.
 * Results from buildFilteredWordSet() are cached automatically.
 */
export function generateSessionPayload(
  input: GeneratePayloadInput,
): GenerationResult {
  const { config, dictionary, weakKeyChars = [] } = input;

  // Layer 2: filter + score (uses 10-min TTL cache internally)
  const filteredSet = buildFilteredWordSet(dictionary, config);

  if (filteredSet.words.length === 0) {
    throw new Error(
      `No words available for lesson "${config.id}" with ` +
      `allowedKeys=[${config.allowedKeys.join(',')}]`,
    );
  }

  // Layer 5 & 6: generate adaptive text
  return generateSessionText(config, filteredSet, weakKeyChars);
}
