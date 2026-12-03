'use client';

/**
 * Academy chapter progression is now verified and persisted authoritatively
 * server-side inside POST /api/sessions (via useSessionSubmit passing chapterId
 * and difficulty). This hook is retained as a no-op for component compatibility.
 */
export function useAcademyProgress() {
  // Handled atomically by useSessionSubmit → POST /api/sessions
}
