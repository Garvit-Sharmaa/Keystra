import crypto from 'crypto';
import type { AuthTokens } from '@keystra/shared';

interface StoredOAuthExchange {
  tokens:    AuthTokens & { userId: string };
  expiresAt: number;
}

const CODE_TTL_MS   = 60_000; // 60 seconds, single-use
const MAX_ENTRIES   = 1_000;
const codeMap       = new Map<string, StoredOAuthExchange>();

function pruneExpired() {
  const now = Date.now();
  for (const [k, v] of codeMap) {
    if (v.expiresAt <= now) codeMap.delete(k);
  }
  // Evict oldest entries if cap exceeded
  while (codeMap.size >= MAX_ENTRIES) {
    const oldestKey = codeMap.keys().next().value;
    if (!oldestKey) break;
    codeMap.delete(oldestKey);
  }
}

export function createOAuthExchangeCode(tokens: AuthTokens & { userId: string }): string {
  pruneExpired();
  const code = crypto.randomBytes(24).toString('base64url');
  codeMap.set(code, { tokens, expiresAt: Date.now() + CODE_TTL_MS });
  return code;
}

export function consumeOAuthExchangeCode(code: string): (AuthTokens & { userId: string }) | null {
  pruneExpired();
  const entry = codeMap.get(code);
  if (!entry) return null;
  codeMap.delete(code); // single-use
  if (entry.expiresAt <= Date.now()) return null;
  return entry.tokens;
}
