// Runs Vitest once and hands back its JSON report. The runner calls the
// Vitest entry point with the same Node that is running the checkpoint,
// so no shell, no PATH lookup and no tsx are involved.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { exec } from './exec.mjs';

// Pass { config } to use a Vitest config other than the repo's default.
export function runVitest(root, files, { config } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'shoal-checkpoint-'));
  const outFile = join(dir, 'report.json');
  try {
    const entry = join(root, 'node_modules', 'vitest', 'vitest.mjs');
    const run = exec(root, process.execPath, [
      entry,
      'run',
      ...(config ? ['--config', config] : []),
      '--reporter=json',
      `--outputFile=${outFile}`,
      ...files,
    ]);
    let report = null;
    try {
      report = JSON.parse(readFileSync(outFile, 'utf8'));
    } catch {
      return {
        ok: false,
        error: 'Vitest produced no report. ' + (run.error ?? run.stderr),
        tests: [],
      };
    }
    const tests = [];
    for (const suite of report.testResults ?? []) {
      for (const t of suite.assertionResults ?? []) {
        tests.push({
          file: suite.name,
          name: t.fullName ?? t.title,
          status: t.status,
        });
      }
    }
    return { ok: true, tests };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// Looks a test up by its full name ("describe test") in a Vitest result.
export function findTest(result, fullName) {
  return result.tests.find((t) => t.name === fullName) ?? null;
}
