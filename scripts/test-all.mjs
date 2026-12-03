// Runs every suite in turn (types, Vitest, checkpoints, labs, agents, worker,
// Leverage Log) and
// prints one PASS or FAIL line per suite. Exit code 1 if any failed.
// The browser smoke test is separate: `npm run smoke`.
import { spawnSync } from 'node:child_process';

const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const suites = [
  'typecheck',
  'test',
  'test:checkpoints',
  'test:labs',
  'test:agents',
  'test:agents:py',
  'typecheck:agents',
  'test:worker',
  'test:leverage',
];
const results = [];

for (const suite of suites) {
  console.log(`\n=== npm run ${suite}`);
  const run = spawnSync(npm, ['run', '--silent', suite], {
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  results.push([suite, run.status === 0]);
}

console.log('');
for (const [suite, ok] of results) {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${suite}`);
}
process.exit(results.every(([, ok]) => ok) ? 0 : 1);
