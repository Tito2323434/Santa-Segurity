import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

// Support Netlify Database (NETLIFY_DB_URL) seamlessly for Prisma
if (!process.env.DATABASE_URL && process.env.NETLIFY_DB_URL) {
  process.env.DATABASE_URL = process.env.NETLIFY_DB_URL;
}

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().min(1),
  TRUST_PROXY: z.string().default('1'),
  CORS_ORIGINS: z.string().default('http://localhost:5173,http://localhost:3000'),
  CROSS_ORIGIN_COOKIES: z.enum(['true', 'false']).default('false'),
  LICENSE_HMAC_SECRET: z.string().min(32).default('dev-license-hmac-secret-change-in-production-32chars'),
  MASTER_ENCRYPTION_KEY: z.string().min(32).default('dev-master-encryption-key-change-in-prod-32bytes'),
  JWT_ADMIN_SECRET: z.string().min(32).default('dev-admin-jwt-secret-change-in-production-32chars'),
  SESSION_TTL_HOURS: z.coerce.number().int().positive().default(12),
  TOKEN_TTL_SECONDS: z.coerce.number().int().positive().default(3600),
  GRACE_WINDOW_HOURS: z.coerce.number().int().positive().default(24),
  REPLAY_WINDOW_SECONDS: z.coerce.number().int().positive().default(300),
  ADMIN_BOOTSTRAP_EMAIL: z.string().email().optional(),
  ADMIN_BOOTSTRAP_USERNAME: z.string().min(3).optional(),
  ADMIN_BOOTSTRAP_PASSWORD: z.string().min(12).optional(),
  CODEX_MARKET_API_URL: z.string().optional(),
  CODEX_MARKET_API_KEY: z.string().optional(),
  CODEX_MARKET_WEBHOOK_SECRET: z.string().optional(),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('Invalid environment variables:', parsed.error.flatten().fieldErrors);
  throw new Error('Invalid environment configuration');
}

export const env = parsed.data;

if (env.NODE_ENV === 'production') {
  const devDefaults = [
    env.LICENSE_HMAC_SECRET,
    env.MASTER_ENCRYPTION_KEY,
    env.JWT_ADMIN_SECRET,
  ].some((v) => v.startsWith('dev-'));
  if (devDefaults) {
    throw new Error('Production environment must override all default cryptographic secrets');
  }
}

export function getTrustProxySetting(): boolean | number | string {
  const raw = env.TRUST_PROXY.trim();
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  const num = Number(raw);
  if (!Number.isNaN(num) && Number.isInteger(num) && num >= 0) return num;
  return raw;
}
