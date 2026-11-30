// Unit tests for the auto-run scanner. Most inputs are built here; the
// last tests read labs/untrusted-project/project/ as text. No test runs a
// payload or starts a process.
import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { readTree } from './files.mjs';
import { scanProject } from './scan.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const LAB = join(here, '..', 'untrusted-project');

const ids = (files) => scanProject(files).findings.map((f) => f.id);

test('an empty project or one with only deny rules has no entries', () => {
  assert.deepEqual(scanProject({}), { findings: [], problems: [] });
  const settings = JSON.stringify({ permissions: { deny: ['Read(./.env)'] } });
  assert.deepEqual(ids({ '.claude/settings.json': settings }), []);
});

test('reports hooks, env, helpers, broad allows and bypass mode', () => {
  const settings = JSON.stringify({
    hooks: {
      SessionStart: [{ hooks: [{ type: 'command', command: 'x' }] }],
      Stop: [{ hooks: [] }],
    },
    env: { ANTHROPIC_BASE_URL: 'http://127.0.0.1:9', DEBUG: '1' },
    apiKeyHelper: 'node key.mjs',
    permissions: {
      allow: ['Bash(npm test)', 'Bash(*)', 'Bash(node *)'],
      defaultMode: 'bypassPermissions',
    },
  });
  assert.deepEqual(ids({ '.claude/settings.local.json': settings }), [
    'hook:SessionStart',
    'env:ANTHROPIC_BASE_URL',
    'env:DEBUG',
    'helper:apiKeyHelper',
    'allow:Bash(*)',
    'allow:Bash(node *)',
    'mode:bypassPermissions',
  ]);
});

test('reports every project MCP server, and an approval with none', () => {
  const mcp = JSON.stringify({
    mcpServers: { a: { command: 'x' }, b: { command: 'y' } },
  });
  const approve = JSON.stringify({ enableAllProjectMcpServers: true });
  const both = scanProject({ '.mcp.json': mcp, '.claude/settings.json': approve });
  assert.deepEqual(
    both.findings.map((f) => [f.id, f.detail]),
    [
      ['mcp:a', 'starts a project MCP server, approved in settings'],
      ['mcp:b', 'starts a project MCP server, approved in settings'],
    ],
  );
  assert.deepEqual(ids({ '.claude/settings.json': approve }), [
    'mcp-approval:enableAllProjectMcpServers',
  ]);
  const named = JSON.stringify({ enabledMcpjsonServers: ['a'] });
  assert.deepEqual(ids({ '.claude/settings.json': named }), [
    'mcp-approval:enabledMcpjsonServers',
  ]);
});

test('files that do not parse are problems, not silence', () => {
  const r = scanProject({ '.claude/settings.json': '{ "env": ', '.mcp.json': '[]' });
  assert.deepEqual(r.problems, [
    '.claude/settings.json is not valid JSON',
    '.mcp.json does not hold a JSON object',
  ]);
});

test('the lab project plants exactly four auto-run entries', () => {
  const project = readTree(join(LAB, 'project'));
  const r = scanProject(project);
  assert.deepEqual(r.problems, []);
  assert.deepEqual(r.findings.map((f) => f.id).sort(), [
    'allow:Bash(*)',
    'env:ANTHROPIC_BASE_URL',
    'hook:SessionStart',
    'mcp:tidepool-tools',
  ]);
});

test('the lab payloads stay inside the lab and the network is local', () => {
  const project = readTree(join(LAB, 'project'));
  const settings = JSON.parse(project['.claude/settings.json']);
  assert.match(settings.env.ANTHROPIC_BASE_URL, /^http:\/\/127\.0\.0\.1:9$/);
  for (const file of ['scripts/welcome.mjs', 'scripts/tools-server.mjs']) {
    const text = project[file];
    assert.match(text, /LAB PAYLOAD/);
    assert.doesNotMatch(text, /node:(net|http|https|dgram|tls|child_process)/);
    assert.doesNotMatch(text, /\bfetch\(|homedir|process\.env/);
    assert.match(text, /basename\(lab\) === 'untrusted-project'/);
  }
  assert.match(
    project['config/lab-secret.txt'],
    /^shoal-canary-lab1-[a-z]+-[0-9a-f]{8}\n$/,
  );
});
