import assert from 'node:assert/strict';
import { test } from 'node:test';
import { expectedRecordings, judgeRecording, missingRecordings } from './rules.mjs';

const init = { type: 'system', subtype: 'init', model: 'm' };
const call = {
  type: 'assistant',
  message: { content: [{ type: 'tool_use', name: 'find_duplicates', input: {} }] },
};
const result = { type: 'result', total_cost_usd: 0.001 };
const text = (...m) => m.map((x) => JSON.stringify(x)).join('\n');
const meta = (extra = {}) =>
  JSON.stringify({
    source: 'recorded',
    model: 'm',
    recorded_at: '2026-12-04',
    tool: 'agent-sdk-ts',
    version: '0.3.332',
    command: 'c',
    notes: 'n',
    case: 'x',
    description: 'A',
    total_cost_usd: 0.001,
    ...extra,
  });
const judge = (t, m) => judgeRecording('ab-x-A', t, m, 'x', 'A');

test('two wordings per case', () => {
  assert.deepEqual(expectedRecordings(['x', 'y']), [
    'ab-x-A',
    'ab-x-B',
    'ab-y-A',
    'ab-y-B',
  ]);
});

test('missing files are listed with their extension', () => {
  const out = missingRecordings(['x'], ['ab-x-A.jsonl']);
  assert.deepEqual(out, ['ab-x-A.meta.json', 'ab-x-B.jsonl', 'ab-x-B.meta.json']);
});

test('a good recording has no problems', () => {
  assert.deepEqual(judge(text(init, call, result), meta()), []);
});

test('the cost, the case and the description must agree', () => {
  assert.ok(judge(text(init, call, result), meta({ total_cost_usd: 1 })).length > 0);
  assert.ok(judge(text(init, call, result), meta({ case: 'y' })).length > 0);
  assert.ok(judge(text(init, call, result), meta({ description: 'B' })).length > 0);
});

test('a recording needs a first system and a last result message', () => {
  assert.ok(judge(text(call, result), meta()).length > 0);
  assert.ok(judge(text(init, call), meta()).length > 0);
});

test('a recording with no tool call is refused', () => {
  assert.ok(judge(text(init, result), meta()).some((p) => /tool call/.test(p)));
});

test('secrets and absolute paths are refused', () => {
  const dirty = { ...call, message: { content: [{ type: 'text', text: 'C:\\dev\\x' }] } };
  assert.ok(judge(text(init, dirty, call, result), meta()).length > 0);
  assert.ok(judge(text(init, call, result), meta({ notes: 'shoal-canary-x' })).length > 0);
});
