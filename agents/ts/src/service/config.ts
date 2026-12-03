// Paths, limits and the settings file of the triage service. Provided; no
// SDK import and no model id (docs/specs/triage-service.md).
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const STATE_DIR = join('data', 'triage');
export const CONFIG_FILE = join('config', 'triage-service.json');
export const DB_NAME = 'service.db';
export const LOG_NAME = 'log.jsonl';
export const GOOD_FIRST_FIX = 'good-first-fix';
export const DEFAULT_PORT = 8090;
export const LOOPBACK = '127.0.0.1';
export const MAX_BODY = 1024 * 1024;

export interface ServiceConfig {
  daily_cap_usd: number;
  max_attempts: number;
  backoff_seconds: number[];
  tolerance_seconds: number;
  gate: string[];
  protected_paths: string[];
  max_patch_bytes: number;
}

export const DEFAULTS: ServiceConfig = {
  daily_cap_usd: 0.5,
  max_attempts: 3,
  backoff_seconds: [60, 300],
  tolerance_seconds: 300,
  gate: ['node', '--test', 'fixtures/triage/gff-task/plural.check.mjs'],
  protected_paths: ['fixtures/triage/gff-task/plural.check.mjs'],
  max_patch_bytes: 20000,
};

// The defaults, overridden by the keys of the settings file.
export function loadConfig(root: string, path?: string): ServiceConfig {
  const file = path ?? join(root, CONFIG_FILE);
  const config: Record<string, unknown> = { ...DEFAULTS };
  if (existsSync(file)) {
    const data = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
    for (const key of Object.keys(DEFAULTS))
      if (key in data) config[key] = data[key];
  }
  return config as unknown as ServiceConfig;
}

// An ISO 8601 time with a Z (or an offset) as a Date.
export function parseTime(text: string): Date {
  const when = new Date(text);
  if (Number.isNaN(when.getTime()) || !/(Z|[+-]\d\d:?\d\d)$/.test(text)) {
    throw new Error(`time needs a Z or an offset: ${text}`);
  }
  return when;
}

// 2026-12-04T09:00:00.000Z, the form that sorts as text.
export const formatTime = (when: Date): string => when.toISOString();
