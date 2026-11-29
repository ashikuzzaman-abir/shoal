// Runs the unit tests of the checkpoint logic with Node's built-in test
// runner. The test files are listed here, not found by `node --test`'s
// default patterns, which would also pick up scripts/test-all.mjs.
import { readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const base = join(root, 'checkpoints');

const files = [];
for (const entry of readdirSync(base, { withFileTypes: true })) {
  if (!entry.isDirectory()) continue;
  const dir = join(base, entry.name);
  for (const name of readdirSync(dir)) {
    if (name.endsWith('.test.mjs')) files.push(join(dir, name));
  }
}
files.sort();

if (files.length === 0) {
  console.log('no checkpoint tests found');
  process.exit(0);
}

const run = spawnSync(process.execPath, ['--test', ...files], {
  cwd: root,
  stdio: 'inherit',
});
process.exit(run.status ?? 1);
