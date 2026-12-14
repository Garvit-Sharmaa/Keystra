'use client';

// ============================================================
// Keystra Arcade Corpus & Config
//  - Terminal Breach: 8 Programming Languages × 5 Escalating Tiers,
//    4 Difficulties, Stack Presets, and ICE Emergency Interrupts.
//  - Cadence: 4 Difficulties, 3-Act Rhythm Stages, Flow Word Banks.
//  - LocalStorage fallback so Guests & pre-migration DBs keep PBs.
// ============================================================

export type CodeLangId =
  | 'typescript'
  | 'javascript'
  | 'python'
  | 'sql'
  | 'bash'
  | 'rust'
  | 'go'
  | 'cpp';

export interface CodeLangInfo {
  id:     CodeLangId;
  label:  string;
  short:  string;
  color:  string;
}

export const CODE_LANGUAGES: CodeLangInfo[] = [
  { id: 'typescript', label: 'TypeScript', short: 'TS',   color: '#38bdf8' },
  { id: 'javascript', label: 'JavaScript', short: 'JS',   color: '#facc15' },
  { id: 'python',     label: 'Python',     short: 'PY',   color: '#4ade80' },
  { id: 'sql',        label: 'SQL',        short: 'SQL',  color: '#fb923c' },
  { id: 'bash',       label: 'Bash / CLI', short: 'SH',   color: '#a78bfa' },
  { id: 'rust',       label: 'Rust',       short: 'RS',   color: '#f87171' },
  { id: 'go',         label: 'Go',         short: 'GO',   color: '#22d3ee' },
  { id: 'cpp',        label: 'C++',        short: 'C++',  color: '#818cf8' },
];

export const LANGUAGE_PRESETS: Array<{ id: string; label: string; langs: CodeLangId[] }> = [
  { id: 'web',     label: 'Web Full-Stack', langs: ['typescript', 'javascript', 'sql', 'bash'] },
  { id: 'backend', label: 'Backend & Data', langs: ['python', 'sql', 'bash', 'go'] },
  { id: 'systems', label: 'Systems Core',   langs: ['rust', 'cpp', 'go', 'bash'] },
  { id: 'all',     label: 'Polyglot All',   langs: ['typescript', 'javascript', 'python', 'sql', 'bash', 'rust', 'go', 'cpp'] },
];

export type BreachDifficultyId = 'easy' | 'normal' | 'hard' | 'insane';

export interface BreachDifficultyConfig {
  id:                 BreachDifficultyId;
  label:              string;
  codename:           string;
  description:        string;
  tracePerSec:        number; // % trace increase per second (base)
  traceErrorPenalty:  number; // % trace jump on wrong key
  traceClearBonus:    number; // % trace reduced per cleared prompt
  overclockStreak:    number; // clean chars required to trigger Overclock
  scoreMultiplier:    number;
  promptsPerStage:    number;
  iceChance:          number; // 0..1 chance of an ICE spike in stages 3-5
  accent:             string;
}

export const BREACH_DIFFICULTIES: Record<BreachDifficultyId, BreachDifficultyConfig> = {
  easy: {
    id: 'easy',
    label: 'Easy',
    codename: 'Script Kiddie',
    description: 'Slow trace, clean snippets, forgiving error tolerance.',
    tracePerSec: 1.55,
    traceErrorPenalty: 0.9,
    traceClearBonus: 7,
    overclockStreak: 12,
    scoreMultiplier: 1.0,
    promptsPerStage: 3,
    iceChance: 0,
    accent: '#10b981',
  },
  normal: {
    id: 'normal',
    label: 'Normal',
    codename: 'Operative',
    description: 'Balanced trace pressure, real syntax & occasional ICE.',
    tracePerSec: 2.35,
    traceErrorPenalty: 1.8,
    traceClearBonus: 6,
    overclockStreak: 15,
    scoreMultiplier: 1.35,
    promptsPerStage: 4,
    iceChance: 0.25,
    accent: '#38bdf8',
  },
  hard: {
    id: 'hard',
    label: 'Hard',
    codename: 'Ghost',
    description: 'Fast trace, steeper error spikes, active ICE counter-hacks.',
    tracePerSec: 3.15,
    traceErrorPenalty: 2.8,
    traceClearBonus: 5,
    overclockStreak: 18,
    scoreMultiplier: 1.75,
    promptsPerStage: 4,
    iceChance: 0.45,
    accent: '#f59e0b',
  },
  insane: {
    id: 'insane',
    label: 'Insane',
    codename: 'Zero-Day',
    description: 'Relentless trace, dense payloads, 2.5x score multiplier.',
    tracePerSec: 4.0,
    traceErrorPenalty: 4.2,
    traceClearBonus: 4.5,
    overclockStreak: 20,
    scoreMultiplier: 2.5,
    promptsPerStage: 5,
    iceChance: 0.65,
    accent: '#f43f5e',
  },
};

export interface BreachStageSpec {
  stage:       number;
  name:        string;
  nodeCode:    string;
  description: string;
  traceScale:  number; // scales difficulty tracePerSec
  isBoss?:     boolean;
}

export const BREACH_STAGES: BreachStageSpec[] = [
  { stage: 1, name: 'Recon & Perimeter', nodeCode: 'NODE-01', description: 'Scan open ports and inject initial probes.', traceScale: 0.85 },
  { stage: 2, name: 'Firewall Bypass',   nodeCode: 'NODE-02', description: 'Chain pipes, flags, and syntax tunnels.',    traceScale: 1.0  },
  { stage: 3, name: 'Auth Matrix',       nodeCode: 'NODE-03', description: 'Forge tokens and watch for ICE spikes.',     traceScale: 1.12 },
  { stage: 4, name: 'Encryption Layer',  nodeCode: 'NODE-04', description: 'Sustain Overclock through dense payloads.',  traceScale: 1.24 },
  { stage: 5, name: 'Kernel Vault',      nodeCode: 'VAULT-05', description: '3-phase root extraction under full trace.', traceScale: 1.35, isBoss: true },
];

export const ICE_COMMANDS = [
  'FLUSH --ice',
  'KILL -9 443',
  'REKEY 0xFF',
  'DROP PACKET',
  'PURGE TRACE',
  'MASK 127.0.0.1',
  'XOR 0xDEADBEEF',
  'ABORT HOOK',
];

// Snippets keyed by language → tier (1..5)
const SNIPPETS: Record<CodeLangId, Record<1 | 2 | 3 | 4 | 5, string[]>> = {
  typescript: {
    1: [
      'const port: number = 443;',
      'let token: string = "ok";',
      'type NodeId = string | number;',
      'export const active = true;',
      'const keys: string[] = [];',
    ],
    2: [
      'const ids = nodes.map((n) => n.id);',
      'interface Session { id: string; wpm: number; }',
      'const ok = status === 200 && !flagged;',
      'async function ping(url: string): Promise<void>',
      'const map = new Map<string, number>();',
    ],
    3: [
      'type Result<T> = { ok: true; data: T } | { ok: false };',
      'const clean = entries.filter((e) => e.score > 900);',
      'const headers: Record<string, string> = { Auth: key };',
      'export function clamp(v: number, lo = 0, hi = 100)',
      'const { userId, rank = "bronze" } = payload;',
    ],
    4: [
      'const sum = rows.reduce((acc, r) => acc + r.xp, 0);',
      'function pick<T, K extends keyof T>(obj: T, key: K)',
      'const token = jwt.sign({ sub: id }, secret, { expiresIn: "15m" });',
      'await Promise.all(ids.map((id) => fetchNode(id)));',
      'const rate = Math.round((correct / Math.max(1, total)) * 100);',
    ],
    5: [
      'export const verify = <T>(raw: unknown, guard: (x: unknown) => x is T): T | null',
      'const merged = { ...defaults, ...overrides, syncedAt: Date.now() } as const;',
      'if (!res.ok) throw new ApiError(body?.error?.message ?? "FAIL", res.status);',
    ],
  },
  javascript: {
    1: [
      'const host = "10.0.0.1";',
      'let retries = 3;',
      'console.log("connected");',
      'const list = [1, 2, 3];',
      'return status === 200;',
    ],
    2: [
      'const data = await res.json();',
      'const uniq = [...new Set(items)];',
      'Object.entries(cfg).forEach(([k, v]) => set(k, v));',
      'const safe = input?.trim() ?? "";',
      'export default function boot(env)',
    ],
    3: [
      'const hash = crypto.createHash("sha256").update(key).digest("hex");',
      'const delay = (ms) => new Promise((r) => setTimeout(r, ms));',
      'const sorted = scores.sort((a, b) => b.wpm - a.wpm);',
      'window.addEventListener("keydown", onKey, { passive: false });',
      'const match = /^sk_[a-z0-9]{16}$/.test(secret);',
    ],
    4: [
      'const grouped = logs.reduce((m, x) => ((m[x.id] ??= []).push(x), m), {});',
      'fetch("/api/vault", { method: "POST", body: JSON.stringify(req) })',
      'const delta = performance.now() - startTs;',
      'try { JSON.parse(raw); } catch (err) { return null; }',
    ],
    5: [
      'const pipe = (...fns) => (x) => fns.reduce((v, fn) => fn(v), x);',
      'const proxy = new Proxy(target, { get: (o, k) => (k in o ? o[k] : 0) });',
      'const chunk = (arr, n) => Array.from({ length: Math.ceil(arr.length / n) });',
    ],
  },
  python: {
    1: [
      'port = 8080',
      'nodes = ["alpha", "beta"]',
      'def ping(host: str) -> bool:',
      'return len(keys) > 0',
      'status = {"ok": True}',
    ],
    2: [
      'evens = [x * 2 for x in range(16) if x % 2 == 0]',
      'with open("vault.key", "r") as f:',
      'tokens = {k: v for k, v in items if v > 0}',
      'async def fetch_node(url: str) -> dict:',
      'assert score >= 0 and accuracy <= 100',
    ],
    3: [
      'digest = hashlib.sha256(payload.encode()).hexdigest()',
      'ranked = sorted(users, key=lambda u: u["wpm"], reverse=True)',
      'match code: case 200: return "OK"; case _: return "ERR"',
      'from dataclasses import dataclass, field',
      'delta = round((hits / max(1, total)) * 100, 2)',
    ],
    4: [
      'results = await asyncio.gather(*(scan(ip) for ip in targets))',
      'if (m := re.search(r"token=([a-f0-9]+)", line)):',
      'df.groupby("lang")["wpm"].agg(["mean", "max"])',
      'raise ValueError(f"invalid node id: {node_id!r}")',
    ],
    5: [
      'def retry(times: int = 3): return lambda fn: functools.wraps(fn)(fn)',
      'merged = {**base_cfg, **{k: v for k, v in env.items() if v is not None}}',
      'matrix = [[i * j for j in range(1, 5)] for i in range(1, 5)]',
    ],
  },
  sql: {
    1: [
      'SELECT id, username FROM users;',
      'DELETE FROM sessions WHERE id = $1;',
      'SELECT COUNT(*) FROM arcade_scores;',
      'UPDATE users SET xp = xp + 50;',
      'SELECT * FROM nodes LIMIT 10;',
    ],
    2: [
      'SELECT u.username, MAX(s.wpm) FROM sessions s JOIN users u ON u.id = s.user_id;',
      'INSERT INTO tokens (user_id, hash) VALUES ($1, $2) RETURNING id;',
      'CREATE INDEX IF NOT EXISTS idx_scores_top ON arcade_scores (score DESC);',
      'SELECT * FROM users WHERE rank IN (\'diamond\', \'legend\') ORDER BY xp DESC;',
    ],
    3: [
      'SELECT game_id, AVG(accuracy)::numeric(5,2) FROM arcade_scores GROUP BY game_id;',
      'UPDATE user_streaks SET current_streak = current_streak + 1 WHERE user_id = $1;',
      'SELECT DISTINCT ON (user_id) user_id, score FROM arcade_scores ORDER BY user_id, score DESC;',
      'DELETE FROM refresh_tokens WHERE expires_at < NOW() OR revoked_at IS NOT NULL;',
    ],
    4: [
      'WITH top AS (SELECT user_id, MAX(score) AS best FROM arcade_scores GROUP BY 1) SELECT * FROM top;',
      'SELECT id, ROW_NUMBER() OVER (PARTITION BY game_id ORDER BY score DESC) AS pos FROM arcade_scores;',
      'INSERT INTO chapter_progress (user_id, chapter_id) VALUES ($1, $2) ON CONFLICT DO NOTHING;',
    ],
    5: [
      'SELECT u.username, COALESCE(SUM(a.xp_earned), 0) AS xp FROM users u LEFT JOIN arcade_scores a ON a.user_id = u.id GROUP BY u.id HAVING COUNT(a.id) >= 3;',
      'ALTER TABLE arcade_scores ADD CONSTRAINT chk_acc CHECK (accuracy >= 0 AND accuracy <= 100);',
      'EXPLAIN ANALYZE SELECT * FROM sessions WHERE user_id = $1 ORDER BY completed_at DESC LIMIT 25;',
    ],
  },
  bash: {
    1: [
      'ls -la /var/log',
      'chmod 600 ~/.ssh/id_ed25519',
      'ps aux | grep node',
      'curl -s https://api.keystra.dev/health',
      'git status -sb',
    ],
    2: [
      'ssh -i vault.pem admin@10.0.4.12 -p 2222',
      'find ./src -name "*.ts" -type f | wc -l',
      'tar -czf backup.tar.gz ./config ./keys',
      'export NODE_ENV=production && npm run start',
      'lsof -i :4000 | awk \'{print $2}\'',
    ],
    3: [
      'grep -rnE "TODO|FIXME" apps/api/src | head -n 20',
      'openssl rand -hex 32 > .jwt_secret',
      'docker compose up -d --build postgres redis',
      'curl -sX POST -H "Authorization: Bearer $JWT" $API/health',
      'git log --oneline -n 8 --graph --decorate',
    ],
    4: [
      'awk -F"," \'$3 > 95 { sum += $2; n++ } END { print sum/n }\' stats.csv',
      'iptables -A INPUT -p tcp --dport 443 -m state --state NEW -j ACCEPT',
      'jq -r \'.entries[] | "\\(.username): \\(.score)"\' board.json',
      'xargs -P 4 -I {} curl -s -o /dev/null -w "%{http_code}\\n" {}',
    ],
    5: [
      'set -euo pipefail; trap "rm -rf $TMP" EXIT; sha256sum -c checksums.txt',
      'rsync -avz --delete --exclude node_modules ./dist/ deploy@edge:/srv/api/',
      'journalctl -u keystra.service --since "10 min ago" -p err --no-pager',
    ],
  },
  rust: {
    1: [
      'let mut port: u16 = 443;',
      'let nodes: Vec<&str> = vec!["a", "b"];',
      'fn is_ok(code: u16) -> bool { code == 200 }',
      'println!("breach: {}", stage);',
      'const MAX_TRACE: f32 = 100.0;',
    ],
    2: [
      'let sum: u32 = scores.iter().filter(|&&x| x > 10).sum();',
      'match res { Ok(v) => v, Err(e) => return Err(e) }',
      'pub struct Node { pub id: String, pub active: bool }',
      'let map: HashMap<String, usize> = HashMap::new();',
    ],
    3: [
      'if let Some(token) = headers.get("authorization") { verify(token)?; }',
      'impl Display for Rank { fn fmt(&self, f: &mut Formatter) -> Result }',
      'let parsed: Vec<i32> = raw.split(\',\').filter_map(|s| s.parse().ok()).collect();',
      '#[derive(Debug, Clone, Serialize, Deserialize)]',
    ],
    4: [
      'let handle = tokio::spawn(async move { scan_port(ip, 443).await });',
      'fn clamp<T: Ord>(val: T, lo: T, hi: T) -> T { val.max(lo).min(hi) }',
      'Arc::new(RwLock::new(State::default()))',
    ],
    5: [
      'pub async fn breach<F, Fut>(tx: Sender<Event>, f: F) -> Result<(), Box<dyn Error>>',
      'let mut guard = cache.write().map_err(|_| BreachError::Poisoned)?;',
      'bytes.chunks_exact(4).map(|c| u32::from_be_bytes(c.try_into().unwrap()))',
    ],
  },
  go: {
    1: [
      'port := 4000',
      'nodes := []string{"alpha", "beta"}',
      'if err != nil { return err }',
      'fmt.Printf("stage %d\\n", n)',
      'defer conn.Close()',
    ],
    2: [
      'ctx, cancel := context.WithTimeout(bg, 5*time.Second)',
      'type Score struct { User string `json:"user"`; WPM int }',
      'ch := make(chan string, 16)',
      'for i, v := range items { total += v }',
    ],
    3: [
      'go func(id string) { results <- probe(ctx, id) }(nodeID)',
      'mu.Lock(); defer mu.Unlock(); cache[key] = val',
      'if err := json.NewDecoder(r.Body).Decode(&req); err != nil',
      'mux.HandleFunc("GET /health", handleHealth)',
    ],
    4: [
      'select { case msg := <-ch: handle(msg); case <-ctx.Done(): return }',
      'hash := sha256.Sum256([]byte(secret + nonce))',
      'sort.Slice(rows, func(i, j int) bool { return rows[i].Score > rows[j].Score })',
    ],
    5: [
      'func Retry[T any](ctx context.Context, n int, fn func() (T, error)) (T, error)',
      'var wg sync.WaitGroup; wg.Add(len(jobs)); defer wg.Wait()',
      'http.Error(w, "trace detected", http.StatusTooManyRequests)',
    ],
  },
  cpp: {
    1: [
      'int port = 443;',
      'std::string host = "10.0.0.1";',
      'std::vector<int> ids = {1, 2, 3};',
      'bool ok = (status == 200);',
      'return score * 2;',
    ],
    2: [
      'for (const auto& node : nodes) { ping(node); }',
      'std::unordered_map<std::string, int> freq;',
      'auto ptr = std::make_unique<Session>(userId);',
      'std::sort(v.begin(), v.end(), std::greater<int>());',
    ],
    3: [
      'template <typename T> T clamp(T v, T lo, T hi) { return std::min(hi, std::max(lo, v)); }',
      'std::lock_guard<std::mutex> guard(mtx_);',
      'auto it = std::find_if(a.begin(), a.end(), [](int x) { return x > 90; });',
      'constexpr uint32_t MASK = 0xDEADBEEF;',
    ],
    4: [
      'std::optional<Token> verify(std::string_view raw) noexcept;',
      'auto sum = std::accumulate(v.begin(), v.end(), 0LL);',
      'std::thread worker([&queue, id]() { queue.push(id); });',
    ],
    5: [
      'template <std::integral T> constexpr T rotl(T x, int k) noexcept { return (x << k) | (x >> (32 - k)); }',
      'std::transform(in.begin(), in.end(), out.begin(), [](auto c) { return c ^ 0x5A; });',
      'if (auto res = pool.acquire(); res.has_value()) { res->execute(); }',
    ],
  },
};

export interface BreachPrompt {
  lang: CodeLangId;
  code: string;
  isIce?: boolean;
}

export function pickBreachPrompts(
  langs: CodeLangId[],
  stage: number,
  count: number,
  iceChance: number,
): BreachPrompt[] {
  const safeLangs: CodeLangId[] = langs.length > 0 ? langs : ['typescript'];
  const tier = Math.min(5, Math.max(1, stage)) as 1 | 2 | 3 | 4 | 5;

  // Build pool across all selected languages (primary tier + neighbor tier for variety)
  const pool: BreachPrompt[] = [];
  for (const lang of safeLangs) {
    for (const code of SNIPPETS[lang][tier]) {
      pool.push({ lang, code });
    }
    if (pool.length < count * 2 && tier > 1) {
      const prev = (tier - 1) as 1 | 2 | 3 | 4 | 5;
      for (const code of SNIPPETS[lang][prev].slice(0, 2)) {
        pool.push({ lang, code });
      }
    }
  }

  // Fisher-Yates shuffle
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }

  const chosen: BreachPrompt[] = [];
  for (let i = 0; i < count; i++) {
    chosen.push(pool[i % pool.length]);
    // Inject an ICE spike mid-stage on stages 3..5 based on difficulty
    if (stage >= 3 && i === Math.floor(count / 2) - 1 && Math.random() < iceChance) {
      const iceCmd = ICE_COMMANDS[Math.floor(Math.random() * ICE_COMMANDS.length)];
      chosen.push({ lang: 'bash', code: iceCmd, isIce: true });
    }
  }

  return chosen;
}

// ── Cadence Difficulty & Word Banks ─────────────────────────────────────────

export type CadenceDifficultyId = 'chill' | 'groove' | 'flow' | 'metronome';

export interface CadenceDifficultyConfig {
  id:               CadenceDifficultyId;
  label:            string;
  description:      string;
  perfectWindowMs:  number;
  greatWindowMs:    number;
  goodWindowMs:     number;
  charStepBeats:    number; // beat fraction per character note
  wordGapBeats:     number; // breathing rest between word ribbons
  wordCount:        number; // total words across 3 acts
  scoreMultiplier:  number;
  accent:           string;
}

export const CADENCE_DIFFICULTIES: Record<CadenceDifficultyId, CadenceDifficultyConfig> = {
  chill: {
    id: 'chill',
    label: 'Chill',
    description: 'Generous timing window, smooth 8th-note flow with wide phrase gaps.',
    perfectWindowMs: 115,
    greatWindowMs: 195,
    goodWindowMs: 280,
    charStepBeats: 0.5,
    wordGapBeats: 1.5,
    wordCount: 14,
    scoreMultiplier: 1.0,
    accent: '#10b981',
  },
  groove: {
    id: 'groove',
    label: 'Groove',
    description: 'Tighter 8th-note groove with rhythmic words across 3 acts.',
    perfectWindowMs: 90,
    greatWindowMs: 160,
    goodWindowMs: 235,
    charStepBeats: 0.5,
    wordGapBeats: 1.0,
    wordCount: 18,
    scoreMultiplier: 1.35,
    accent: '#38bdf8',
  },
  flow: {
    id: 'flow',
    label: 'Flowstate',
    description: 'Pro triplet beat lock — fast steady momentum across 3 acts.',
    perfectWindowMs: 70,
    greatWindowMs: 130,
    goodWindowMs: 195,
    charStepBeats: 1 / 3,
    wordGapBeats: 1.0,
    wordCount: 22,
    scoreMultiplier: 1.8,
    accent: '#a855f7',
  },
  metronome: {
    id: 'metronome',
    label: 'Metronome',
    description: 'Razor-sharp 16th-note ±55ms Perfect window. Pure precision.',
    perfectWindowMs: 55,
    greatWindowMs: 105,
    goodWindowMs: 160,
    charStepBeats: 0.25,
    wordGapBeats: 1.0,
    wordCount: 24,
    scoreMultiplier: 2.4,
    accent: '#f43f5e',
  },
};

const CADENCE_WORDS_SHORT = [
  'pulse', 'drift', 'glow', 'beat', 'flow', 'echo', 'wave', 'sync', 'spark', 'flux',
  'neon', 'bass', 'drop', 'vibe', 'rush', 'fade', 'peak', 'tone', 'core', 'haze',
  'grid', 'beam', 'zero', 'nova', 'volt', 'mint', 'dawn', 'dusk', 'mist', 'loop',
  'pace', 'step', 'lift', 'zoom', 'pure', 'calm', 'keen', 'bold', 'crisp', 'swift',
];

const CADENCE_WORDS_MED = [
  'rhythm', 'cadence', 'velocity', 'harmonic', 'spectrum', 'momentum', 'resonance',
  'midnight', 'overdrive', 'waveform', 'sequence', 'starlight', 'precision', 'kinetic',
  'frequency', 'electric', 'synapse', 'horizon', 'crystal', 'phantom', 'quantum',
  'solstice', 'mirage', 'cascade', 'circuit', 'aurora', 'eclipse', 'gravity', 'monolith',
];

const CADENCE_WORDS_PRO = [
  'syncopate', 'metronome', 'polyphonic', 'arpeggio', 'cybernetic', 'luminance',
  'hypersonic', 'oscillator', 'equilibrium', 'kaleidoscope', 'chronometer', 'resonator',
  'transistor', 'wavelength', 'accelerando', 'modulation', 'distortion', 'telemetry',
];

export function generateCadenceSequence(difficulty: CadenceDifficultyId, count: number): string[] {
  const pool =
    difficulty === 'chill'
      ? CADENCE_WORDS_SHORT
      : difficulty === 'groove'
      ? [...CADENCE_WORDS_SHORT, ...CADENCE_WORDS_MED]
      : difficulty === 'flow'
      ? [...CADENCE_WORDS_MED, ...CADENCE_WORDS_SHORT.slice(0, 15)]
      : [...CADENCE_WORDS_MED, ...CADENCE_WORDS_PRO];

  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    out.push(pool[Math.floor(Math.random() * pool.length)]);
  }
  return out;
}

// ── LocalStorage Personal Best Fallback (scoped per userId) ─────────────────

const LOCAL_KEY_PREFIX = 'keystra-arcade-local-bests-v2:';

function scopedStorageKey(userId?: string | null): string {
  return `${LOCAL_KEY_PREFIX}${userId || 'guest'}`;
}

export interface LocalArcadeBest {
  bestScore:    number;
  bestRank:     string;
  highestStage: number;
  bestWpm:      number;
  bestCombo:    number;
  runsPlayed:   number;
  clears:       number;
}

const RANK_ORDER: Record<string, number> = { 'S+': 5, S: 4, A: 3, B: 2, C: 1 };

export function saveLocalArcadeBest(
  gameId: 'terminal-breach' | 'cadence',
  run: { score: number; rank: string; stageReached: number; completed: boolean; wpm: number; maxCombo: number },
  userId?: string | null,
): void {
  if (typeof window === 'undefined') return;
  try {
    const key = scopedStorageKey(userId);
    const raw = localStorage.getItem(key);
    const map: Record<string, LocalArcadeBest> = raw ? JSON.parse(raw) : {};
    const prev = map[gameId];
    const bestRank =
      prev && (RANK_ORDER[prev.bestRank] ?? 0) > (RANK_ORDER[run.rank] ?? 0)
        ? prev.bestRank
        : run.rank;

    map[gameId] = {
      bestScore:    Math.max(prev?.bestScore ?? 0, Math.round(run.score)),
      bestRank,
      highestStage: Math.max(prev?.highestStage ?? 0, run.stageReached),
      bestWpm:      Math.max(prev?.bestWpm ?? 0, Math.round(run.wpm)),
      bestCombo:    Math.max(prev?.bestCombo ?? 0, run.maxCombo),
      runsPlayed:   (prev?.runsPlayed ?? 0) + 1,
      clears:       (prev?.clears ?? 0) + (run.completed ? 1 : 0),
    };
    localStorage.setItem(key, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

export function loadLocalArcadeBests(userId?: string | null): Record<string, LocalArcadeBest> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(scopedStorageKey(userId));
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}
