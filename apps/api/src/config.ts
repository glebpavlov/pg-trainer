import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
dotenv.config({ path: path.join(rootDir, '.env'), quiet: true });

function list(value: string | undefined): string[] {
  return (value ?? '')
    .split(/[\s,]+/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function numberFromEnv(name: string, fallback: number, min = 0): number {
  const parsed = Number(process.env[name]);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.floor(parsed));
}

export const config = {
  port: numberFromEnv('API_PORT', 3000, 1),
  appDbUrl:
    process.env.APP_DATABASE_URL ??
    'postgres://trainer_app:trainer_app_dev@127.0.0.1:55432/pg_trainer',
  sandboxAdminDbUrl:
    process.env.SANDBOX_ADMIN_DATABASE_URL ??
    'postgres://trainer_sandbox_owner:trainer_sandbox_owner_dev@127.0.0.1:55432/pg_trainer_sandbox',
  sandboxRunnerDbUrl:
    process.env.SANDBOX_RUNNER_DATABASE_URL ??
    'postgres://trainer_sandbox_runner:trainer_sandbox_runner_dev@127.0.0.1:55432/pg_trainer_sandbox',
  gemini: {
    keys: list(process.env.GEMINI_API_KEYS),
    proxies: list(process.env.GEMINI_PROXIES),
    model: process.env.GEMINI_MODEL?.trim() || 'gemini-3.5-flash-lite',
    // There is always a gap between the end of one HTTP request and the start of the next.
    cooldownMs: numberFromEnv('GEMINI_COOLDOWN_MS', 6500, 1000),
    requestTimeoutMs: numberFromEnv('GEMINI_REQUEST_TIMEOUT_MS', 90000, 5000),
    proxyFailureCooldownMs: 120_000,
    defaultKeyQuotaCooldownMs: 10 * 60_000,
  },
} as const;
