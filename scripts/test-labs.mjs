// Runs the unit tests of the lab logic (labs/lib/*.test.mjs) with Node's
// built-in test runner. The tests read the lab files as data and never
// run a payload, so they run anywhere, not only in the devcontainer.
// Tested on Windows 11 (Git Bash, PowerShell) with Node 22.18.
import { existsSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const base = join(root, 'labs', 'lib');

const files = existsSync(base)
  ? readdirSync(base)
      .filter((name) => name.endsWith('.test.mjs'))
      .map((name) => join(base, name))
      .sort()
  : [];

if (files.length === 0) {
  console.log('no lab tests found');
  process.exit(0);
}

const run = spawnSync(process.execPath, ['--test', ...files], {
  cwd: root,
  stdio: 'inherit',
});
process.exit(run.status ?? 1);
