// Limits, the model lookup and the repository root. No SDK import.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const LIMITS = {
  // The run stops after this many turns, and when the estimated cost
  // reaches the budget (USD). Both are passed to the SDK by options.
  maxTurns: 12,
  maxBudgetUsd: 0.25,
  // consume gives up after this many tool errors in a row.
  toolErrorsInARow: 3,
} as const;

export const DEFAULT_RECORDING = 'fixtures/recorded/ch17/explain-ok.jsonl';

export function repoRoot(): string {
  return fileURLToPath(new URL('../../../', import.meta.url));
}

// The model comes from the environment (SHOAL_MODEL), then from
// config/models.json under `key` ("explain" for shoal-explain, "triage" for
// the triage service). No other file names a model.
export function resolveModel(
  root: string,
  env: Record<string, string | undefined> = process.env,
  key = 'explain',
): string {
  const fromEnv = env.SHOAL_MODEL?.trim();
  if (fromEnv) return fromEnv;
  const file = join(root, 'config', 'models.json');
  const models = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
  const model = models[key];
  if (typeof model !== 'string' || model === '') {
    throw new Error(`config/models.json has no "${key}" model`);
  }
  return model;
}
