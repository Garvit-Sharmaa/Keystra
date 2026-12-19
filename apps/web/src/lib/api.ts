'use client';

export function getApiBase(): string {
  if (typeof window !== 'undefined') {
    const desktopUrl = (window as unknown as { __KEYSTRA_API_URL__?: string }).__KEYSTRA_API_URL__;
    if (desktopUrl && desktopUrl.trim()) return desktopUrl.trim().replace(/\/+$/, '');
  }
  const envUrl = process.env.NEXT_PUBLIC_API_URL?.trim();
  return (envUrl || 'http://localhost:4000').replace(/\/+$/, '');
}

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code?: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

let tokenRefresher: (() => Promise<string | null>) | null = null;

/** Registered by useAuthLifecycle so apiFetch can await a single-flight refresh and retry once on 401. */
export function registerTokenRefresher(fn: (() => Promise<string | null>) | null) {
  tokenRefresher = fn;
}

export async function apiFetch<T = unknown>(
  path: string,
  options: RequestInit & { token?: string; _retried?: boolean } = {},
): Promise<T> {
  const { token, headers: extraHeaders, _retried = false, ...rest } = options;

  const headers = new Headers(extraHeaders);
  if (!headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const response = await fetch(`${getApiBase()}${path}`, {
    ...rest,
    headers,
    credentials: 'include',
  });

  // Parse body regardless — error responses also return JSON
  const body = await response.json().catch(() => ({
    success: false,
    error: { message: 'Unexpected non-JSON response', code: 'PARSE_ERROR' },
  }));

  if (!response.ok) {
    const isAuthEndpoint =
      path.startsWith('/api/auth/login') ||
      path.startsWith('/api/auth/register') ||
      path.startsWith('/api/auth/refresh') ||
      path.startsWith('/api/auth/logout') ||
      path.startsWith('/api/auth/me');

    if (response.status === 401 && !isAuthEndpoint && !_retried && token && tokenRefresher) {
      const freshToken = await tokenRefresher().catch(() => null);
      if (freshToken && freshToken !== token) {
        return apiFetch<T>(path, { ...rest, headers: extraHeaders, token: freshToken, _retried: true });
      }
    } else if (response.status === 401 && !isAuthEndpoint && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('auth:401'));
    }

    throw new ApiError(
      body?.error?.message ?? `HTTP ${response.status}`,
      response.status,
      body?.error?.code,
    );
  }

  return body.data as T;
}


/** Auth */
export const authApi = {
  register: (body: { email: string; username: string; password: string }) =>
    apiFetch<{ accessToken: string; refreshToken: string; expiresIn: number; userId: string }>(
      '/api/auth/register', { method: 'POST', body: JSON.stringify(body) },
    ),

  login: (body: { email: string; password: string }) =>
    apiFetch<{ accessToken: string; refreshToken: string; expiresIn: number; userId: string }>(
      '/api/auth/login', { method: 'POST', body: JSON.stringify(body) },
    ),

  refresh: (refreshToken: string) =>
    apiFetch<{ accessToken: string; refreshToken: string; expiresIn: number }>(
      '/api/auth/refresh', { method: 'POST', body: JSON.stringify({ refreshToken }) },
    ),

  logout: (refreshToken?: string) =>
    apiFetch<{ loggedOut: boolean }>(
      '/api/auth/logout', { method: 'POST', body: JSON.stringify({ refreshToken }) },
    ),

  exchangeOAuthCode: (code: string) =>
    apiFetch<{ accessToken: string; refreshToken: string; expiresIn: number; userId: string }>(
      '/api/auth/oauth/exchange', { method: 'POST', body: JSON.stringify({ code }) },
    ),

  me: (token: string) =>
    apiFetch<{ sub: string; email: string; username: string; rank: string }>(
      '/api/auth/me', { token },
    ),
};

export interface SessionHistoryItem {
  id:            string;
  wpm:           number;
  raw_wpm:       number;
  accuracy:      number | string;
  consistency:   number | string;
  duration_ms:   number;
  mode:          string;
  language:      string;
  correct_words: number;
  word_count:    number;
  is_flagged:    boolean;
  completed_at:  string;
}

/** Sessions */
export const sessionsApi = {
  submit: (payload: unknown, token: string) =>
    apiFetch<{
      sessionId: string;
      xpGained: number;
      isFlagged: boolean;
      newXp?: number;
      newLevel?: number;
      leveledUp?: boolean;
      newRank?: string;
      unlockedAchievements?: Array<{ slug: string; xpReward: number }>;
    }>(
      '/api/sessions', { method: 'POST', body: JSON.stringify(payload), token },
    ),

  list: (token: string, limit = 20, offset = 0) =>
    apiFetch<SessionHistoryItem[]>(
      `/api/sessions?limit=${limit}&offset=${offset}`, { token },
    ),
};

export interface AchievementItem {
  id:          string;
  slug:        string;
  name:        string;
  description: string;
  xpReward:    number;
  condition:   { type: string; threshold: number };
  unlocked:    boolean;
  unlockedAt:  string | null;
}

export interface LeaderboardEntry {
  position:      number;
  userId:        string;
  username:      string;
  wpm:           number;
  accuracy:      number;
  xp:            number;
  level:         number;
  tier:          string;
  totalSessions: number;
  isCurrentUser: boolean;
}

/** Analytics */
export const analyticsApi = {
  dashboard: (token: string) =>
    apiFetch<{
      stats: {
        totalSessions: number; avgWpm: number; bestWpm: number;
        avgRawWpm: number; avgAccuracy: number; streakDays: number;
        totalTimeMs: number; xp: number; level?: number; rank: string;
      };
      wpmHistory: { sessionIndex: number; wpm: number; accuracy: number; completedAt: string }[];
    }>('/api/analytics/dashboard', { token }),

  weakKeys: (token: string) =>
    apiFetch<{
      keyChar: string; errorRate: number; avgLatencyMs: number; sampleCount: number;
    }[]>('/api/analytics/weak-keys', { token }),

  achievements: (token: string) =>
    apiFetch<AchievementItem[]>('/api/analytics/achievements', { token }),

  leaderboard: (period: 'all' | 'daily', metric: 'wpm' | 'xp', token?: string) =>
    apiFetch<{ period: string; metric: string; entries: LeaderboardEntry[] }>(
      `/api/analytics/leaderboard?period=${period}&metric=${metric}`,
      token ? { token } : {},
    ),

  dailyChallenge: () =>
    apiFetch<{ date: string; challengeId: string; words: string[]; wordCount: number }>(
      '/api/analytics/daily-challenge',
    ),
};

export interface RacePlayerSnapshot {
  id:            string;
  username:      string;
  progress:      number;
  wpm:           number;
  accuracy:      number;
  finished:      boolean;
  finishOrder?:  number;
  finishTimeMs?: number;
}

export interface RaceRoomSnapshot {
  code:            string;
  hostId:          string;
  status:          'waiting' | 'countdown' | 'racing' | 'finished';
  words:           string[];
  countdownEndsAt: number | null;
  startedAt:       number | null;
  players:         RacePlayerSnapshot[];
}

export const raceApi = {
  createRoom: (body: { username?: string; wordCount?: number }, token?: string) =>
    apiFetch<{ room: RaceRoomSnapshot; player: { id: string; username: string; token: string } }>(
      '/api/race/rooms',
      { method: 'POST', body: JSON.stringify(body), ...(token ? { token } : {}) },
    ),

  joinRoom: (code: string, body: { username?: string; playerId?: string }, token?: string) =>
    apiFetch<{ room: RaceRoomSnapshot; player: { id: string; username: string; token: string } }>(
      `/api/race/rooms/${encodeURIComponent(code)}/join`,
      { method: 'POST', body: JSON.stringify(body), ...(token ? { token } : {}) },
    ),

  startRoom: (code: string, playerId?: string, playerToken?: string, token?: string) =>
    apiFetch<{ room: RaceRoomSnapshot }>(
      `/api/race/rooms/${encodeURIComponent(code)}/start`,
      { method: 'POST', body: JSON.stringify({ playerId, playerToken }), ...(token ? { token } : {}) },
    ),

  updateProgress: (
    code: string,
    body: { playerId?: string; playerToken?: string; progress: number; wpm: number; accuracy: number; finished?: boolean },
    token?: string,
  ) =>
    apiFetch<{ room: RaceRoomSnapshot }>(
      `/api/race/rooms/${encodeURIComponent(code)}/progress`,
      { method: 'POST', body: JSON.stringify(body), ...(token ? { token } : {}) },
    ),

  streamUrl: (code: string) => `${getApiBase()}/api/race/rooms/${encodeURIComponent(code)}/stream`,
};

/** Lessons / Academy */
export interface LessonListItem {
  id: string;
  name: string;
  description: string;
  stage: number;
  targetKeys: string[];
  allowedCount: number;
  baseDifficulty: number;
  wordCount: number;
  locked: boolean;
}

export interface LessonPayload {
  lessonId: string;
  text: string;
  words: string[];
  wordCount: number;
  targetKeysCovered: string[];
  weakKeysCovered: string[];
  config: {
    allowedKeys: string[];
    targetKeys: string[];
    baseDifficulty: number;
  };
}

export interface ChapterProgressItem {
  chapterId:        string;
  difficulty:       'easy' | 'intermediate' | 'professional';
  wpmAchieved:      number;
  accuracyAchieved: number;
  completedAt:      string;
}

export const lessonsApi = {
  list: (token?: string) =>
    apiFetch<{ lessons: LessonListItem[]; total: number }>(
      '/api/lessons', token ? { token } : {},
    ),

  generate: (lessonId: string, token: string) =>
    apiFetch<LessonPayload>(
      `/api/lessons/${lessonId}/generate`, { token },
    ),

  /** Fetch all completed chapter IDs for the current user */
  getProgress: (token: string) =>
    apiFetch<{ chapters: ChapterProgressItem[]; total: number }>(
      '/api/lessons/progress', { token },
    ),

  /** Mark a chapter complete (idempotent — safe to call multiple times) */
  markProgress: (
    payload: {
      chapterId:        string;
      difficulty:       'easy' | 'intermediate' | 'professional';
      wpmAchieved:      number;
      accuracyAchieved: number;
    },
    token: string,
  ) =>
    apiFetch<void>(
      '/api/lessons/progress',
      { method: 'POST', body: JSON.stringify(payload), token },
    ),
};

export type ArcadeGameId = 'terminal-breach' | 'cadence';

export interface ArcadeRunPayload {
  gameId:       ArcadeGameId;
  difficulty:   string;
  score:        number;
  rank:         'S+' | 'S' | 'A' | 'B' | 'C';
  stageReached: number;
  completed:    boolean;
  wpm:          number;
  accuracy:     number;
  maxCombo:     number;
  metadata?:    Record<string, unknown>;
}

export interface ArcadeLeaderboardItem {
  position:      number;
  userId:        string;
  username:      string;
  score:         number;
  rank:          string;
  difficulty:    string;
  stageReached:  number;
  completed:     boolean;
  wpm:           number;
  accuracy:      number;
  maxCombo:      number;
  metadata:      Record<string, unknown>;
  createdAt:     string;
  isCurrentUser: boolean;
}

export interface ArcadeGameBest {
  bestScore:    number;
  highestStage: number;
  bestWpm:      number;
  bestCombo:    number;
  runsPlayed:   number;
  clears:       number;
}

export const arcadeApi = {
  submitRun: (payload: ArcadeRunPayload, token: string) =>
    apiFetch<{
      runId:     string | null;
      persisted: boolean;
      xpEarned:  number;
      newXp?:    number;
      newLevel?: number;
      leveledUp?: boolean;
      newRank?:  string;
    }>('/api/arcade/runs', { method: 'POST', body: JSON.stringify(payload), token }),

  leaderboard: (gameId: ArcadeGameId, difficulty?: string, token?: string) => {
    const qs = new URLSearchParams({ gameId });
    if (difficulty && difficulty !== 'all') qs.set('difficulty', difficulty);
    return apiFetch<{ gameId: ArcadeGameId; entries: ArcadeLeaderboardItem[] }>(
      `/api/arcade/leaderboard?${qs.toString()}`,
      token ? { token } : {},
    );
  },

  mySummary: (token: string) =>
    apiFetch<{
      bestByGame: Record<string, ArcadeGameBest>;
      recentRuns: Array<{
        id:           string;
        gameId:       ArcadeGameId;
        difficulty:   string;
        score:        number;
        rank:         string;
        stageReached: number;
        completed:    boolean;
        wpm:          number;
        accuracy:     number;
        maxCombo:     number;
        metadata:     Record<string, unknown>;
        xpEarned:     number;
        createdAt:    string;
      }>;
    }>('/api/arcade/me', { token }),
};