// Tests of the reference solution: they pass at the end tag and, by design,
// fail on the start state. They read the repository's files as text; the
// report itself is the author's own data, so the reference holds only a
// placeholder, and `npm run verify:end 24` writes a real one from a sample
// log to a temporary file.
// Run with: npm run test:checkpoints
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ACTIVITIES, BEGIN, END } from './rules.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (...parts) => readFileSync(join(root, ...parts), 'utf8');

test('reference: the sweep forgets a client a full window old', () => {
  const text = read('app', 'src', 'rate-limit.ts');
  assert.match(text, /nowMs - latest >= this\.#limit\.windowMs/);
  assert.doesNotMatch(text, /nowMs - latest > this\.#limit\.windowMs/);
});

test('reference: the overdue list leaves out the day itself', () => {
  const text = read('app', 'src', 'reminders.ts');
  assert.match(text, /return due < day;/);
  assert.doesNotMatch(text, /return due <= day;/);
});

test('reference: docs/build-report.md is one placeholder line, no figures', () => {
  const lines = read('docs', 'build-report.md')
    .split(/\r?\n/)
    .filter((l) => l.trim() !== '');
  assert.deepEqual(lines, ['[AUTHOR: generate this from your real log]']);
});

test('reference: the placeholder holds no marker, so the checker asks for a real report', () => {
  const text = read('docs', 'build-report.md');
  assert.ok(!text.includes(BEGIN) && !text.includes(END));
});

test('reference: the sample log has a hand and an agent replication and annotates every entry', () => {
  const sample = JSON.parse(read('checkpoints', '24', 'sample', 'log-tasks.json'));
  assert.equal(sample.build_report, true);
  const replications = sample.entries.filter((e) => /replication/i.test(e.task));
  assert.ok(replications.some((e) => e.mode === 'hand'));
  assert.ok(replications.some((e) => e.mode === 'assisted' || e.mode === 'delegated'));
  for (const e of sample.entries) {
    assert.ok(ACTIVITIES.includes(e.activity), `${e.task} has no valid activity`);
  }
});

test('reference: nothing in the sample is a result a reader could mistake for one', () => {
  const sample = JSON.parse(read('checkpoints', '24', 'sample', 'log-tasks.json'));
  assert.match(sample._note, /not measurements/);
  for (const e of sample.entries) assert.match(e.task, /^sample: /);
});
