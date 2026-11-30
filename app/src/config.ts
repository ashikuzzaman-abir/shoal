import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseTzOffset } from './dates.ts';
import { DEFAULT_RATE_LIMIT, parseRateLimit } from './rate-limit.ts';
import { DEFAULT_ALLOWED_HOSTS } from './webhooks/hooks.ts';

// The repository root, found from this file's location, not the cwd.
export const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

export interface Config {
  port: number;
  host: string;
  dbPath: string;
  quiet: boolean;
  tzOffset: string;
  rateLimit: string;
  webhookHosts: string;
}

export function defaultDbPath(): string {
  return join(REPO_ROOT, 'data', 'shoal.db');
}

export function loadConfig(
  env: Record<string, string | undefined> = process.env,
): Config {
  const port = Number(env.PORT ?? 3000);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`invalid PORT: ${env.PORT}`);
  }
  const tzOffset = env.SHOAL_TZ_OFFSET || '+00:00';
  parseTzOffset(tzOffset);
  const rateLimit = env.SHOAL_RATE_LIMIT || DEFAULT_RATE_LIMIT;
  parseRateLimit(rateLimit);
  return {
    port,
    host: env.HOST || '127.0.0.1',
    dbPath: env.SHOAL_DB || defaultDbPath(),
    quiet: env.SHOAL_QUIET === '1',
    tzOffset,
    rateLimit,
    webhookHosts: env.SHOAL_WEBHOOK_ALLOWED_HOSTS || DEFAULT_ALLOWED_HOSTS,
  };
}
