import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// The repository root, found from this file's location, not the cwd.
export const REPO_ROOT = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
);

export interface Config {
  port: number;
  host: string;
  dbPath: string;
  quiet: boolean;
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
  return {
    port,
    host: env.HOST || '127.0.0.1',
    dbPath: env.SHOAL_DB || defaultDbPath(),
    quiet: env.SHOAL_QUIET === '1',
  };
}
