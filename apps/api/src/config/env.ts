import dotenv from 'dotenv';
import path from 'path';
import { z } from 'zod';

// Load .env from current working directory, monorepo root .env, or apps/api/.env
dotenv.config();
dotenv.config({ path: path.resolve(__dirname, '../../../../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const envSchema = z.object({
  NODE_ENV:       z.enum(['development', 'production', 'test']).default('development'),
  PORT:           z.coerce.number().optional(),
  API_PORT:       z.coerce.number().default(4000),
  API_SECRET_KEY: z.string().min(32, 'API_SECRET_KEY must be at least 32 characters').optional(),

  // PostgreSQL
  DATABASE_URL:      z.string().url(),
  POSTGRES_HOST:     z.string().default('localhost'),
  POSTGRES_PORT:     z.coerce.number().default(5432),
  POSTGRES_USER:     z.string().default('typingmaster'),
  POSTGRES_PASSWORD: z.string().optional(),
  POSTGRES_DB:       z.string().default('typingmaster'),

  // Redis
  REDIS_URL:     z.string().default('redis://localhost:6379'),

  // JWT
  JWT_SECRET:          z.string().min(32),
  JWT_EXPIRES_IN:      z.string().default('15m'),
  JWT_REFRESH_SECRET:  z.string().min(32),
  JWT_REFRESH_EXPIRES_IN: z.string().default('7d'),

  // OAuth
  GOOGLE_CLIENT_ID:     z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  GOOGLE_CALLBACK_URL:  z.string().optional(),
  GITHUB_CLIENT_ID:     z.string().optional(),
  GITHUB_CLIENT_SECRET: z.string().optional(),
  GITHUB_CALLBACK_URL:  z.string().optional(),

  // Observability
  LOG_LEVEL: z.enum(['trace','debug','info','warn','error','fatal']).default('info'),
  SENTRY_DSN: z.string().optional(),

  // Upstash REST Redis (optional — enables distributed rate limiting)
  UPSTASH_REDIS_REST_URL:   z.string().url().optional(),
  UPSTASH_REDIS_REST_TOKEN: z.string().optional(),
  FRONTEND_URL:             z.string().url().optional(),

  // Required in production; optional locally so dev env doesn't hard-crash.
  // The producer (bullmq.ts) guards against missing values at call-time.
  QSTASH_TOKEN:               z.string().optional(),
  QSTASH_CURRENT_SIGNING_KEY: z.string().optional(),
  QSTASH_NEXT_SIGNING_KEY:    z.string().optional(),
  // The public-facing URL of this API — QStash needs an https:// target to POST to.
  // Example: https://api.keystra.app  (no trailing slash)
  PUBLIC_API_URL: z.string().url().optional(),
}).superRefine((data, ctx) => {
  if (data.NODE_ENV === 'production' && !data.FRONTEND_URL) {
    ctx.addIssue({
      code:    z.ZodIssueCode.custom,
      path:    ['FRONTEND_URL'],
      message: 'FRONTEND_URL is required in production for CORS and OAuth callbacks',
    });
  }
});

// Parse and freeze — crash early on misconfiguration
const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  console.error('❌ Invalid environment variables:');
  console.error(parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = Object.freeze(parsed.data);
export type Env = typeof env;
