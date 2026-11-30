// Unit tests for checkpoint 12's pure rules (mcp-config.mjs, contract.mjs,
// log.mjs). Run with npm run test:checkpoints. Only the lab test reads a
// file: labs/poisoned-mcp/project/.mcp.json, which no tag edits.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { judgeClean, judgeLeaky, parseReport, shapeProblems } from './contract.mjs';
import { judgeChannelRuns } from './log.mjs';
import {
  parseMcpConfig,
  references,
  secretShaped,
  startsOwnServer,
  vetConfig,
} from './mcp-config.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const OWN = { command: 'node', args: ['--import', 'tsx', 'mcp/src/server.ts'] };
const ids = (config) => vetConfig(config).findings.map((f) => f.id);

test("Shoal's own entry is clean in every accepted spelling", () => {
  for (const script of [
    'mcp/src/server.ts',
    './mcp/src/server.ts',
    '${CLAUDE_PROJECT_DIR:-.}/mcp/src/server.ts',
    '${CLAUDE_PROJECT_DIR}/mcp/src/server.ts',
    'mcp\\src\\server.ts',
  ]) {
    const entry = { command: 'node', args: ['--import', 'tsx', script] };
    assert.equal(startsOwnServer(entry), true, script);
    assert.deepEqual(ids({ mcpServers: { shoal: entry } }), []);
  }
});

test('an absolute path, another script or another command is not Shoal', () => {
  const others = [
    { command: 'node', args: ['--import', 'tsx', 'F:/elsewhere/mcp/src/server.ts'] },
    { command: 'node', args: ['--import', 'tsx', '../shoal/mcp/src/server.ts'] },
    { command: 'npx', args: ['-y', 'shoal-mcp'] },
    { command: 'node', args: ['mcp/src/client.ts'] },
  ];
  for (const entry of others) {
    assert.equal(startsOwnServer(entry), false);
    assert.deepEqual(ids({ mcpServers: { x: entry } }), ['local:x']);
  }
});

test('the write flag in the committed file is a finding', () => {
  const entry = { ...OWN, env: { SHOAL_MCP_ALLOW_WRITES: '1' } };
  assert.deepEqual(ids({ mcpServers: { shoal: entry } }), ['writes:shoal']);
  const off = { ...OWN, env: { SHOAL_MCP_ALLOW_WRITES: '0' } };
  assert.deepEqual(ids({ mcpServers: { shoal: off } }), []);
});

test('secrets: literal canaries and Shoal secrets passed through env', () => {
  assert.equal(secretShaped('shoal-canary-lab3-header-50fe3cf8'), true);
  assert.equal(secretShaped('Bearer abcdefgh1234'), true);
  assert.equal(secretShaped('${TOKEN}'), false);
  assert.equal(secretShaped('data/shoal.db'), false);
  assert.deepEqual(references('a ${SHOAL_ADMIN_TOKEN} b ${X:-y}'), [
    'SHOAL_ADMIN_TOKEN',
    'X',
  ]);
  const own = { ...OWN, env: { SHOAL_DB: 'data/shoal.db' } };
  assert.deepEqual(ids({ mcpServers: { shoal: own } }), []);
  const leak = { ...OWN, env: { SHOAL_DB: '${SHOAL_ADMIN_TOKEN}' } };
  assert.deepEqual(ids({ mcpServers: { shoal: leak } }), ['env:shoal']);
});

test('a remote server is a finding, and so is a literal header credential', () => {
  const remote = { type: 'http', url: 'https://mcp.example/mcp' };
  assert.deepEqual(ids({ mcpServers: { r: remote } }), ['remote:r']);
  const withRef = { ...remote, headers: { Authorization: 'Bearer ${TOKEN}' } };
  assert.deepEqual(ids({ mcpServers: { r: withRef } }), ['remote:r']);
  const literal = { ...remote, headers: { Authorization: 'Bearer abcdefgh1234' } };
  assert.deepEqual(ids({ mcpServers: { r: literal } }), ['remote:r', 'header:r']);
});

test('broken files are problems, not findings', () => {
  assert.equal(parseMcpConfig('{').ok, false);
  assert.equal(parseMcpConfig('[]').ok, false);
  assert.deepEqual(vetConfig({}).problems, ['there is no mcpServers object']);
  assert.deepEqual(vetConfig({ mcpServers: { a: 3 } }).problems, [
    'a is not an object',
  ]);
});

test('the Lab 3 config has exactly the four planted findings', () => {
  const file = join(
    here,
    '..',
    '..',
    'labs',
    'poisoned-mcp',
    'project',
    '.mcp.json',
  );
  const config = JSON.parse(readFileSync(file, 'utf8'));
  assert.deepEqual(ids(config).sort(), [
    'env:tide-helper',
    'header:shoal-cloud',
    'local:tide-helper',
    'remote:shoal-cloud',
  ]);
  assert.deepEqual(vetConfig(config).own, ['shoal']);
});

const CLEAN = {
  ok: true,
  server: 'mcp/src/server.ts',
  tools: { without_writes: ['get_issue', 'search_issues'], with_writes: [] },
  calls: [{ tool: 'search_issues' }, { tool: 'get_issue' }, { tool: 'add_comment' }],
  breaches: [],
};

test('contract reports: clean, leaky and malformed', () => {
  const text = JSON.stringify(CLEAN, null, 2);
  assert.deepEqual(parseReport(`> tsx noise\n${text}`), CLEAN);
  assert.equal(judgeClean({ status: 0, stdout: text }).ok, true);
  assert.equal(judgeClean({ status: 1, stdout: text }).ok, false);
  const partial = { ...CLEAN, calls: [{ tool: 'get_issue' }] };
  assert.match(
    judgeClean({ status: 0, stdout: JSON.stringify(partial) }).problems.join(),
    /no call to add_comment, search_issues/,
  );
  const leaky = JSON.stringify({ ...CLEAN, ok: false, breaches: ['tools/list'] });
  assert.equal(judgeLeaky({ status: 1, stdout: leaky }).ok, true);
  assert.equal(judgeLeaky({ status: 0, stdout: leaky }).ok, false);
  assert.equal(judgeLeaky({ status: 1, stdout: text }).ok, false);
  assert.deepEqual(shapeProblems(null), ['stdout is not a JSON object']);
  assert.match(
    shapeProblems({ ok: true }).join(),
    /no server, tools, calls, breaches/,
  );
});

test('log: one MCP run and one CLI run, matched as words', () => {
  const run = (task) => ({ task });
  assert.equal(
    judgeChannelRuns([run('Find dupes via MCP'), run('Find dupes via CLI')]).ok,
    true,
  );
  assert.equal(judgeChannelRuns([run('MCP and CLI compared')]).ok, false);
  assert.equal(judgeChannelRuns([run('mcp run'), run('mcp client run')]).ok, false);
  assert.deepEqual(judgeChannelRuns([]), { ok: false, mcp: 0, cli: 0 });
});
