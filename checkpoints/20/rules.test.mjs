import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { evalsShape } from './rules.mjs';

const GOOD = `
name: Evals
on:
  push:
  pull_request:
  workflow_dispatch:
    inputs:
      live:
        type: boolean
        default: false
permissions:
  contents: read
jobs:
  replay:
    runs-on: ubuntu-latest
    timeout-minutes: 10
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1
      - run: npm ci
      - run: npm run evals -- run --variant baseline
      - run: npm run evals -- gate --baseline baseline --candidate v2 --max-drop 0.05 --max-cost-usd 0.25
  live:
    if: github.event_name == 'workflow_dispatch' && inputs.live
    needs: replay
    runs-on: ubuntu-latest
    timeout-minutes: 30
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1
      - run: npm run evals -- run --variant v2 --live --max-cost-usd 0.40
        env:
          ANTHROPIC_API_KEY: \${{ secrets.ANTHROPIC_API_KEY }}
`;

const without = (text, from, to = '') => text.replace(from, to);

test('a replay-by-default workflow with a capped live job is clean', () => {
  assert.deepEqual(evalsShape(GOOD), []);
});

test('the real workflow is clean when it exists', () => {
  let text = null;
  try {
    text = readFileSync(new URL('../../.github/workflows/evals.yml', import.meta.url), 'utf8');
  } catch {
    return;
  }
  assert.deepEqual(evalsShape(text), []);
});

test('a live step with no dispatch guard is a problem', () => {
  const bad = without(GOOD, "    if: github.event_name == 'workflow_dispatch' && inputs.live\n");
  assert.match(evalsShape(bad).join(';'), /without a manual dispatch/);
});

test('a live step with no cost cap is a problem', () => {
  const bad = without(GOOD, ' --max-cost-usd 0.40');
  assert.match(evalsShape(bad).join(';'), /without --max-cost-usd/);
});

test('a gate with no thresholds is a problem', () => {
  const bad = without(GOOD, ' --max-drop 0.05 --max-cost-usd 0.25');
  assert.match(evalsShape(bad).join(';'), /gate step lacks/);
});

test('a key for the whole workflow is a problem', () => {
  const bad = without(GOOD, 'permissions:', 'env:\n  ANTHROPIC_API_KEY: ${{ secrets.ANTHROPIC_API_KEY }}\npermissions:');
  assert.match(evalsShape(bad).join(';'), /whole workflow/);
});

test('no push or pull_request trigger is a problem', () => {
  const bad = without(GOOD, '  push:\n  pull_request:\n');
  assert.match(evalsShape(bad).join(';'), /replay would never run/);
});

test('a missing replay step is a problem', () => {
  const bad = without(GOOD, '      - run: npm run evals -- run --variant baseline\n');
  assert.match(evalsShape(bad).join(';'), /no step replays/);
});

test('Chapter 15 lint problems are reported too', () => {
  const bad = without(GOOD, '    timeout-minutes: 10\n');
  assert.match(evalsShape(bad).join(';'), /timeout-minutes/);
});
