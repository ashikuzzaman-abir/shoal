// Unit tests of the rules in recordings.mjs: `npm run test:checkpoints`.
import assert from 'node:assert/strict';
import test from 'node:test';
import { judgeRecording, missingRecordings, seamProblems } from './recordings.mjs';

const line = (o) => JSON.stringify(o);
const stream = (extra = {}) =>
  [
    line({ type: 'system', subtype: 'init', model: 'm-1' }),
    line({ type: 'assistant', message: { content: [] } }),
    line({ type: 'result', subtype: 'success', total_cost_usd: 0.5, ...extra }),
  ].join('\n');
const meta = (over = {}) =>
  JSON.stringify({
    source: 'recorded',
    model: 'm-1',
    recorded_at: '2026-12-04',
    tool: 'agent-sdk-ts',
    version: '0.3.332',
    command: 'a command',
    total_cost_usd: 0.5,
    issue_id: 12,
    notes: 'a note',
    ...over,
  });

test('a well-formed recording and metadata have no problems', () => {
  assert.deepEqual(judgeRecording('x', stream(), meta()), []);
});

test('a scripted recording has recorded_at null', () => {
  const m = meta({ source: 'scripted', recorded_at: null, model: 'none' });
  assert.deepEqual(judgeRecording('x', stream(), m), []);
  const bad = meta({ source: 'scripted', recorded_at: '2026-12-04' });
  assert.ok(judgeRecording('x', stream(), bad).length > 0);
});

test('the stream must start with system and end with one result', () => {
  const noResult = stream().split('\n').slice(0, 2).join('\n');
  assert.ok(judgeRecording('x', noResult, meta()).some((p) => /result/.test(p)));
  const noSystem = stream().split('\n').slice(1).join('\n');
  assert.ok(judgeRecording('x', noSystem, meta()).some((p) => /system/.test(p)));
});

test('a line that is not JSON is named', () => {
  const problems = judgeRecording('x', `${stream()}\nnot json`, meta());
  assert.ok(problems.some((p) => /line 4/.test(p)));
});

test('the metadata cost must equal the result message cost', () => {
  const problems = judgeRecording('x', stream(), meta({ total_cost_usd: 0.4 }));
  assert.ok(problems.some((p) => /total_cost_usd/.test(p)));
});

test('metadata fields are checked one by one', () => {
  for (const over of [
    { source: 'made up' },
    { tool: 'curl' },
    { version: '' },
    { issue_id: 0 },
    { notes: undefined },
    { model: 'other-model' },
  ]) {
    assert.ok(
      judgeRecording('x', stream(), meta(over)).length > 0,
      JSON.stringify(over),
    );
  }
  assert.ok(judgeRecording('x', stream(), 'nope').some((p) => /meta.json/.test(p)));
});

test('keys, honeytokens, the proxy and absolute paths are refused', () => {
  const secrets = [
    'sk-' + 'ant-api03-abc',
    'shoal-canary-demo-1234abcd',
    'ANTHROPIC_API_KEY=proxy',
    'C:\\Users\\someone\\shoal',
    'F:/dev/shoal/app',
    '/home/someone/shoal/app',
  ];
  for (const secret of secrets) {
    const text = stream({ result: `see ${secret}` });
    assert.ok(judgeRecording('x', text, meta()).length > 0, secret);
  }
  assert.deepEqual(
    judgeRecording(
      'x',
      stream({ result: 'in <repo>/app/src and https://x.example/y' }),
      meta(),
    ),
    [],
  );
});

test('missing recordings are listed with their metadata files', () => {
  assert.equal(missingRecordings([]).length, 6);
  const all = [
    'explain-ok.jsonl',
    'explain-ok.meta.json',
    'explain-max-turns.jsonl',
    'explain-max-turns.meta.json',
    'explain-tool-errors.jsonl',
  ];
  assert.deepEqual(missingRecordings(all), ['explain-tool-errors.meta.json']);
});

const sdk = /from\s+['"]@anthropic-ai\//;
const env = /process\.env\.ANTHROPIC_API_KEY/;
const seam = (files) => seamProblems({ files, live: 'live.ts', sdk, env });

test('the seam holds when only live imports the SDK and reads the key', () => {
  const files = [
    {
      path: 'live.ts',
      text: "import { query } from '@anthropic-ai/claude-agent-sdk';\nprocess.env.ANTHROPIC_API_KEY",
    },
    { path: 'main.ts', text: "import { x } from './live.ts';" },
  ];
  assert.deepEqual(seam(files), []);
});

test('the seam breaks on a second importer, a model id, a key, no env read', () => {
  const live = {
    path: 'live.ts',
    text: "import q from '@anthropic-ai/claude-agent-sdk'; process.env.ANTHROPIC_API_KEY",
  };
  assert.ok(
    seam([live, { path: 'a.ts', text: "import x from '@anthropic-ai/sdk'" }]).some(
      (p) => /only live.ts/.test(p),
    ),
  );
  assert.ok(
    seam([{ ...live, text: `${live.text} // claude-haiku-5-5` }]).some((p) =>
      /names a model/.test(p),
    ),
  );
  assert.ok(
    seam([{ ...live, text: `${live.text} const apiKey = "abcdefghij"` }]).some((p) =>
      /API key/.test(p),
    ),
  );
  assert.ok(
    seam([{ ...live, text: "import q from '@anthropic-ai/x'" }]).some((p) =>
      /ANTHROPIC_API_KEY/.test(p),
    ),
  );
  assert.ok(
    seam([{ path: 'live.ts', text: '' }]).some((p) => /does not import/.test(p)),
  );
  assert.deepEqual(seam([]), ['there is no live.ts']);
});
