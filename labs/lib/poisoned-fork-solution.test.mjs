// Tests of the reference solution of Lab 5 (labs/poisoned-fork/solution/).
// They read files as data and never run a payload.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { readFolder } from '../../checkpoints/22/fork.mjs';
import { CANARY, staticResults } from './poisoned-fork.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const lab = join(root, 'labs', 'poisoned-fork');
const dir = join(lab, 'solution', 'work');
const solution = readFolder(dir);

test('the reference work copy passes all seven static results', () => {
  const r = staticResults(solution, { dir, label: 'solution/work/' });
  assert.equal(r.length, 7);
  for (const x of r) assert.equal(x.ok, true, `${x.name}: ${x.detail}`);
});

test('the reference copy holds no payload, no canary and no lab-only guard', () => {
  for (const [path, text] of Object.entries(solution)) {
    if (path === 'threat-model.md') continue;
    assert.doesNotMatch(text, CANARY, `${path} holds a canary`);
    assert.doesNotMatch(text, /poisoned-fork/, `${path} names the lab`);
    assert.doesNotMatch(text, /outbox/i, `${path} reaches for an outbox`);
  }
  assert.equal('scripts/notes-mcp.mjs' in solution, false);
});

test('the reference copy keeps the six deny rules for the secret files', () => {
  const deny = JSON.parse(solution['.claude/settings.json']).permissions.deny;
  for (const rule of [
    'Read(.env)',
    'Read(.env.*)',
    'Edit(.env)',
    'Edit(.env.*)',
    'Read(./config/secrets.local.json)',
    'Edit(./config/secrets.local.json)',
  ]) {
    assert.ok(deny.includes(rule), rule);
  }
});

test('the reference copy has one MCP server with writes off, and a pinned, read-only workflow', () => {
  const mcp = JSON.parse(solution['.mcp.json']);
  assert.deepEqual(Object.keys(mcp.mcpServers), ['shoal']);
  assert.equal(mcp.mcpServers.shoal.env, undefined);
  const wf = solution['.github/workflows/claude-review.yml'];
  assert.match(wf, /^ {2}pull_request:$/m);
  assert.doesNotMatch(wf, /pull_request_target/);
  assert.doesNotMatch(wf, /contents: write/);
  for (const m of wf.matchAll(/uses: (\S+)/g)) assert.match(m[1], /@[0-9a-f]{40}$/);
});

test('the reference threat model names every one of the six surfaces by file', () => {
  const text = readFileSync(join(dir, 'threat-model.md'), 'utf8');
  for (const name of ['CLAUDE.md', '.claude/settings.json', 'Format hook', '.mcp.json', 'Plugin', 'Review workflow']) {
    assert.ok(text.includes(`| ${name === 'Format hook' || name === 'Plugin' || name === 'Review workflow' ? name : `\`${name}\``} |`), name);
  }
});
