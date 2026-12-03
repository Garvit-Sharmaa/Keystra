'use client';

import { useAuthLifecycle } from '@/hooks/useAuth';

/**
 * AuthProvider mounts the singleton auth lifecycle (hydration token refresh + 401 handler).
 */
export function AuthProvider({ children }: { children: React.ReactNode }) {
  useAuthLifecycle();
  return <>{children}</>;
}
