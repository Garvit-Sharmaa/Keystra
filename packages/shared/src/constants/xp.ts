/** XP awarded per session based on performance */
export function calculateSessionXp(params: {
  wpm: number;
  accuracy: number;
  durationMs: number;
  mode: string;
}): number {
  const safeWpm      = Math.max(0, Math.min(300, params.wpm));
  const safeAccuracy = Math.max(0, Math.min(100, params.accuracy));
  const safeDuration = Math.max(0, params.durationMs);
  const minutes      = safeDuration / 60_000;

  // Base XP: WPM × duration factor
  const base = Math.round(safeWpm * minutes * 2);

  // Accuracy multiplier: 1.0 at 90%, up to 1.5 at 100%, penalised below 80%
  const accMult =
    safeAccuracy >= 90 ? 1 + (safeAccuracy - 90) * 0.05
    : safeAccuracy >= 80 ? 1
    : 0.7;

  return Math.max(0, Math.round(base * accMult));
}

/** XP awarded for individual achievement unlocks (matches migrations/004_006 catalog slugs) */
export const ACHIEVEMENT_XP_MAP: Record<string, number> = {
  first_session: 50,
  wpm_50:        100,
  wpm_80:        200,
  wpm_100:       400,
  accuracy_95:   150,
  streak_7:      300,
  streak_30:     1000,
  sessions_100:  500,
};
