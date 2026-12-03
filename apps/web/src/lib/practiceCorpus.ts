'use client';

export interface QuoteItem {
  text:   string;
  author: string;
}

export const PRACTICE_QUOTES: QuoteItem[] = [
  { text: 'Simplicity is prerequisite for reliability.', author: 'Edsger W. Dijkstra' },
  { text: 'Programs must be written for people to read, and only incidentally for machines to execute.', author: 'Harold Abelson' },
  { text: 'First, solve the problem. Then, write the code.', author: 'John Johnson' },
  { text: 'The only way to do great work is to love what you do and keep refining your craft every day.', author: 'Steve Jobs' },
  { text: 'Make it work, make it right, make it fast.', author: 'Kent Beck' },
  { text: 'We are what we repeatedly do. Excellence, then, is not an act, but a habit.', author: 'Will Durant' },
  { text: 'Perfection is achieved not when there is nothing more to add, but when there is nothing left to take away.', author: 'Antoine de Saint-Exupery' },
  { text: 'Premature optimization is the root of all evil in programming.', author: 'Donald Knuth' },
  { text: 'Clean code always looks like it was written by someone who cares.', author: 'Robert C. Martin' },
  { text: 'A smooth sea never made a skilled sailor; steady practice turns friction into flow.', author: 'Proverb' },
  { text: 'Talk is cheap. Show me the code.', author: 'Linus Torvalds' },
  { text: 'Good design adds value faster than it adds cost.', author: 'Thomas C. Gale' },
  { text: 'Consistency compounds quietly until speed becomes effortless.', author: 'Keystra' },
  { text: 'Every expert was once a beginner who refused to stop practicing.', author: 'Helen Hayes' },
];

export interface CodeSnippetItem {
  language: string;
  title:    string;
  code:     string;
}

export const CODE_SNIPPETS: CodeSnippetItem[] = [
  {
    language: 'TypeScript',
    title: 'Binary Search',
    code: 'function search(nums: number[], target: number): number { let lo = 0, hi = nums.length - 1; while (lo <= hi) { const mid = (lo + hi) >> 1; if (nums[mid] === target) return mid; if (nums[mid] < target) lo = mid + 1; else hi = mid - 1; } return -1; }',
  },
  {
    language: 'JavaScript',
    title: 'Debounce Helper',
    code: 'export function debounce(fn, delay = 200) { let timer = null; return (...args) => { if (timer) clearTimeout(timer); timer = setTimeout(() => fn(...args), delay); }; }',
  },
  {
    language: 'Python',
    title: 'Frequency Counter',
    code: 'def count_chars(text: str) -> dict[str, int]: counts = {} for ch in text: counts[ch] = counts.get(ch, 0) + 1 return counts',
  },
  {
    language: 'TypeScript',
    title: 'LRU Cache Get',
    code: 'get(key: string): number | undefined { const val = this.map.get(key); if (val === undefined) return undefined; this.map.delete(key); this.map.set(key, val); return val; }',
  },
  {
    language: 'JavaScript',
    title: 'Array Chunk',
    code: 'const chunk = (arr, size) => Array.from({ length: Math.ceil(arr.length / size) }, (_, i) => arr.slice(i * size, i * size + size));',
  },
  {
    language: 'SQL',
    title: 'Top Typists Query',
    code: 'SELECT u.username, MAX(s.wpm) AS best_wpm FROM typing_sessions s JOIN users u ON u.id = s.user_id WHERE s.is_flagged = false GROUP BY u.username ORDER BY best_wpm DESC LIMIT 10;',
  },
];

export function pickRandomQuote(): { words: string[]; label: string } {
  const q = PRACTICE_QUOTES[Math.floor(Math.random() * PRACTICE_QUOTES.length)]!;
  return { words: q.text.split(/\s+/).filter(Boolean), label: `Quote · ${q.author}` };
}

export function pickRandomCodeSnippet(): { words: string[]; label: string } {
  const s = CODE_SNIPPETS[Math.floor(Math.random() * CODE_SNIPPETS.length)]!;
  return { words: s.code.split(/\s+/).filter(Boolean), label: `${s.language} · ${s.title}` };
}

const DAILY_POOL = [
  'velocity', 'rhythm', 'precision', 'keyboard', 'focus', 'pattern', 'motion', 'fluent',
  'cascade', 'balance', 'horizon', 'signal', 'vector', 'method', 'system', 'crystal',
  'anchor', 'bridge', 'sprint', 'steady', 'stride', 'pulse', 'craft', 'spark', 'clarity',
  'matrix', 'cipher', 'tempo', 'cadence', 'stream', 'voyage', 'summit', 'zenith', 'orbit',
  'kinetic', 'reflex', 'neural', 'syntax', 'logic', 'render', 'module', 'engine', 'buffer',
  'memory', 'thread', 'packet', 'deploy', 'kernel', 'script', 'cursor', 'layout',
];

function mulberry32(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function getLocalDailyChallengeWords(dateStr?: string): { words: string[]; date: string } {
  const now  = new Date();
  const date = dateStr ?? `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  let hash = 2166136261;
  for (let i = 0; i < date.length; i++) {
    hash ^= date.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const rng = mulberry32(hash);
  const words: string[] = [];
  for (let i = 0; i < 35; i++) {
    words.push(DAILY_POOL[Math.floor(rng() * DAILY_POOL.length)]!);
  }
  return { words, date };
}

/**
 * Optionally inject punctuation and/or numbers into a generated word list.
 */
export function applyPracticeModifiers(
  words: string[],
  opts: { punctuation?: boolean; numbers?: boolean },
): string[] {
  if (!opts.punctuation && !opts.numbers) return words;
  const punctEnd = ['.', ',', ';', '!', '?', ':'];
  let capitalizeNext = Boolean(opts.punctuation);

  return words.map((w, idx) => {
    let out = w;
    if (opts.numbers && idx > 0 && idx % 6 === 0) {
      return String(Math.floor(10 + Math.random() * 990));
    }
    if (opts.punctuation) {
      if (capitalizeNext && out.length > 0) {
        out = out[0].toUpperCase() + out.slice(1);
        capitalizeNext = false;
      }
      if (idx > 0 && idx % 5 === 4) {
        const p = punctEnd[Math.floor(Math.random() * punctEnd.length)]!;
        out = `${out}${p}`;
        if (p === '.' || p === '!' || p === '?') capitalizeNext = true;
      }
    }
    return out;
  });
}
