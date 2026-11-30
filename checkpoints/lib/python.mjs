// Runs a standard-library unittest file for a checkpoint and hands back
// one result per test, as runVitest does for TypeScript. Python is found
// by scripts/py.mjs (SHOAL_PYTHON, worker/.venv, then python or py -3),
// which also puts worker/ on PYTHONPATH. No shell is involved.
import { join } from 'node:path';
import { exec } from './exec.mjs';

export const MARKER = 'SHOAL-UNITTEST-RESULTS';

// Pure: the results from run_unittest.py's stdout, or null when the
// marker line is missing or does not parse.
export function parseResults(stdout) {
  const lines = stdout.split(/\r?\n/);
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const line = lines[i];
    if (!line.startsWith(`${MARKER} `)) continue;
    try {
      const rows = JSON.parse(line.slice(MARKER.length + 1));
      if (!Array.isArray(rows)) return null;
      return rows.map((r) => ({
        name: String(r.name),
        status:
          r.status === 'passed' || r.status === 'skipped' ? r.status : 'failed',
        detail: typeof r.detail === 'string' ? r.detail : '',
      }));
    } catch {
      return null;
    }
  }
  return null;
}

// `file` is relative to the repository root. Returns { ok, tests } or
// { ok: false, error, tests: [] } when the file did not run at all.
export function runUnittest(root, file) {
  const run = exec(root, process.execPath, [
    join('scripts', 'py.mjs'),
    join('checkpoints', 'lib', 'run_unittest.py'),
    file,
  ]);
  if (run.status === 127) {
    return { ok: false, error: 'Python 3.9 or newer was not found', tests: [] };
  }
  const tests = parseResults(run.stdout);
  if (tests === null) {
    const why = (run.stderr || run.error || '').trim().split(/\r?\n/).slice(-3);
    return {
      ok: false,
      error: `${file} did not run: ${why.join(' ') || `exit ${run.status}`}`,
      tests: [],
    };
  }
  return { ok: true, tests };
}
