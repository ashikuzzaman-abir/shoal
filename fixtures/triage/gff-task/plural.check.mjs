// The gate of the good-first-fix task. Run it with
//   node --test fixtures/triage/gff-task/plural.check.mjs
// It is not a Vitest file on purpose: `npm test` does not collect it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pluralise } from './plural.mjs';

test('several issues get an s', () => {
  assert.equal(pluralise(2, 'issue'), '2 issues');
  assert.equal(pluralise(12, 'comment'), '12 comments');
});

test('none gets an s', () => {
  assert.equal(pluralise(0, 'issue'), '0 issues');
});

test('exactly one does not', () => {
  assert.equal(pluralise(1, 'issue'), '1 issue');
});
