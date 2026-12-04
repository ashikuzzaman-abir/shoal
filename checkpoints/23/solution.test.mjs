// Tests of the reference kit (team-kit/ at ch23-end). They are not in the
// start tag: at the start the kit is full of slots and these would fail.
// Run with: npm run test:checkpoints
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  KIT_FILES,
  checkDataQuestions,
  checkManaged,
  checkPilotPlan,
  checkPointers,
  checkPrTemplate,
  checkReviewPolicy,
  checkWorkshop,
  completeness,
  questions,
  readKit,
  workshopSegments,
} from './kit.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const kit = readKit(join(root, 'team-kit'));
const text = (name) => kit.files[name];

test('reference kit: all ten files exist and no slot is left', () => {
  assert.equal(KIT_FILES.length, 10);
  assert.deepEqual(completeness(kit.files), []);
});

test('reference kit: managed settings pass check 2', () => {
  assert.deepEqual(checkManaged(text('managed-settings.example.json')), []);
});

test('reference kit: the managed file repeats each rule of the project file', () => {
  const settings = join(root, '.claude', 'settings.json');
  const project = JSON.parse(readFileSync(settings, 'utf8'));
  const managed = JSON.parse(text('managed-settings.example.json'));
  for (const list of ['deny', 'ask', 'allow']) {
    for (const rule of project.permissions[list]) {
      const found = managed.permissions[list].includes(rule);
      assert.ok(found, `${list} rule ${rule} is missing`);
    }
  }
});

test('reference kit: the pull request template has exactly four boxes', () => {
  assert.deepEqual(checkPrTemplate(text('agent-pr-template.md')), []);
  const boxes = text('agent-pr-template.md').match(/^- \[ \]/gm) ?? [];
  assert.equal(boxes.length, 4);
});

test('reference kit: the review policy passes check 4', () => {
  assert.deepEqual(checkReviewPolicy(text('review-policy.md')), []);
});

test('reference kit: the pilot plan passes check 5', () => {
  assert.deepEqual(checkPilotPlan(text('pilot-plan.md')), []);
});

test('reference kit: eight questions, each with an example answer', () => {
  const body = text('data-handling-questions.md');
  assert.deepEqual(checkDataQuestions(body), []);
  assert.equal(questions(body).length, 8);
  assert.equal((body.match(/Answer: \[EXAMPLE:/g) ?? []).length, 8);
});

test('reference kit: workshop segments are eight and add up to 90', () => {
  assert.deepEqual(checkWorkshop(text('workshop-90min.md')), []);
  assert.equal(workshopSegments(text('workshop-90min.md')).segments.length, 8);
});

test('reference kit: the workshop times the onboarding run the log wants', () => {
  assert.match(text('workshop-90min.md'), /onboarding/);
});

test('reference kit: the plugin and marketplace file are named and valid', () => {
  assert.deepEqual(checkPointers(kit.files, root), []);
});

test('reference kit: no result is quoted (no percentage, no "times faster")', () => {
  for (const name of KIT_FILES) {
    assert.doesNotMatch(text(name), /\d\s*%|times faster|x faster|\d+x\b/i, name);
  }
});

test('reference kit: what a team must supply is marked as an example', () => {
  assert.match(text('pilot-plan.md'), /\[EXAMPLE:/);
  assert.match(text('measurement-plan.md'), /\[EXAMPLE:/);
  assert.match(text('agent-pr-template.md'), /\[EXAMPLE:/);
});
