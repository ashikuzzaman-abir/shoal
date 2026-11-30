// A stand-in for the test command, so checkpoint 10 can check the stop hook
// without running the real suite. `node fake-tests.mjs fail` prints a
// failure in Vitest's shape and exits 1; `pass` prints a passing summary
// and exits 0. With `--marker <file>` it first writes that file, which is
// how the checkpoint sees whether the hook ran the command at all.
// Tested on Windows 11 (Git Bash and PowerShell 5.1) with Node 22.18.
import { writeFileSync } from 'node:fs';

const args = process.argv.slice(2);
const marker = args.indexOf('--marker');
if (marker !== -1 && args[marker + 1]) writeFileSync(args[marker + 1], 'ran\n');

if (args[0] === 'pass') {
  console.log(' Test Files  3 passed (3)');
  console.log('      Tests  12 passed (12)');
  process.exit(0);
}

console.log(' RUN  v4.1.12 <repo>');
console.log('');
console.log(' FAIL  app/src/dates.test.ts > parseDueDate > keeps the calendar day');
console.log('AssertionError: expected 2026-03-01 to be 2026-02-28');
console.log(' at app/src/dates.test.ts:41:22');
console.log('');
console.log(' Test Files  1 failed | 2 passed (3)');
console.log('      Tests  1 failed | 11 passed (12)');
process.exit(1);
