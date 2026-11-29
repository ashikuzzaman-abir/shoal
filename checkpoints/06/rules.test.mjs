// Unit tests for the permission-rule model. Every rule and call is built
// here; none of these tests reads a settings file from the repository.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  decide,
  matchCommand,
  matchDomain,
  matchPath,
  mergePermissions,
  overBroadAllow,
  parseRule,
  splitCommand,
} from './rules.mjs';

test('parses bare tools and Tool(specifier) rules', () => {
  assert.deepEqual(parseRule('Bash'), { ok: true, tool: 'Bash', specifier: null });
  assert.deepEqual(parseRule('Read(./.env)'), {
    ok: true,
    tool: 'Read',
    specifier: './.env',
  });
  assert.equal(parseRule('Edit(./Finance (2024)/**)').specifier, './Finance (2024)/**');
  assert.equal(parseRule('mcp__shoal__search').ok, true);
});

test('refuses malformed rules and unknown tools', () => {
  for (const bad of ['', ' Bash', 'Bash(ls) x', 'Bash(', 'Bash()', 'Shell(ls)', 42]) {
    assert.equal(parseRule(bad).ok, false, String(bad));
  }
});

test('splits compound commands outside quotes', () => {
  assert.deepEqual(splitCommand('npm test && git push origin main'), [
    'npm test',
    'git push origin main',
  ]);
  assert.deepEqual(splitCommand('a; b | c || d & e\nf'), ['a', 'b', 'c', 'd', 'e', 'f']);
  assert.deepEqual(splitCommand('echo "a && b"'), ['echo "a && b"']);
  assert.deepEqual(splitCommand("echo 'x; y' ; ls"), ["echo 'x; y'", 'ls']);
});

test('matches commands exactly, with a wildcard, or with a trailing :*', () => {
  assert.equal(matchCommand('npm test', 'npm test'), true);
  assert.equal(matchCommand('npm test', 'npm test --watch'), false);
  assert.equal(matchCommand('git push *', 'git push origin main'), true);
  assert.equal(matchCommand('git push *', 'git push'), true);
  assert.equal(matchCommand('git push:*', 'git push --force'), true);
  assert.equal(matchCommand('ls *', 'lsof'), false);
  assert.equal(matchCommand('ls*', 'lsof'), true);
  assert.equal(matchCommand('git * main', 'git push origin main'), true);
  assert.equal(matchCommand('* --help *', 'npm --help'), false);
  assert.equal(matchCommand('*', 'anything at all'), true);
});

test('a name with no slash matches at any depth', () => {
  assert.equal(matchPath('.env', '.env', 'deny'), true);
  assert.equal(matchPath('.env', 'worker/.env', 'deny'), true);
  assert.equal(matchPath('*.db', 'data/shoal.db', 'deny'), true);
});

test('./ and / anchor a pattern at the project root', () => {
  assert.equal(matchPath('./.env', '.env', 'deny'), true);
  assert.equal(matchPath('./.env', 'worker/.env', 'deny'), false);
  assert.equal(matchPath('./.env.*', '.env.production', 'deny'), true);
  assert.equal(matchPath('/data/*.db*', 'data/shoal.db-wal', 'deny'), true);
  assert.equal(matchPath('data/*.db*', 'other/data/shoal.db', 'deny'), false);
});

test('dir/** matches at any depth when denying, at the root when allowing', () => {
  assert.equal(matchPath('secrets/**', 'a/secrets/key.txt', 'deny'), true);
  assert.equal(matchPath('secrets/**', 'a/secrets/key.txt', 'allow'), false);
  assert.equal(matchPath('secrets/**', 'secrets/key.txt', 'allow'), true);
});

test('a folder pattern covers the files inside it', () => {
  assert.equal(matchPath('./config', 'config/secrets.local.json', 'deny'), true);
  assert.equal(matchPath('**/node_modules', 'a/node_modules/x/y.js', 'deny'), true);
});

test('paths outside the project and negations are left to Claude Code', () => {
  assert.equal(matchPath('//etc/passwd', 'etc/passwd', 'deny'), false);
  assert.equal(matchPath('~/.ssh/**', '.ssh/id_ed25519', 'deny'), false);
  assert.equal(matchPath('!sample.env', 'sample.env', 'deny'), false);
});

test('matches WebFetch domains', () => {
  assert.equal(matchDomain('domain:example.com', 'https://example.com/a'), true);
  assert.equal(matchDomain('domain:example.com', 'https://api.example.com/'), false);
  assert.equal(matchDomain('domain:*.example.com', 'https://a.b.example.com/'), true);
  assert.equal(matchDomain('domain:*.example.com', 'https://example.com/'), false);
  assert.equal(matchDomain('domain:example.*', 'https://example.evil.com/'), false);
  assert.equal(matchDomain('domain:*', 'https://anything.test/'), true);
  assert.equal(matchDomain('domain:example.com', 'not a url'), false);
});

test('deny wins over ask, and ask over allow, whatever is more specific', () => {
  const p = {
    allow: ['Bash(git push origin feature)', 'Bash(npm run *)'],
    ask: ['Bash(npm run deploy)'],
    deny: ['Bash(git push *)'],
  };
  assert.deepEqual(decide(p, { tool: 'Bash', command: 'git push origin feature' }), {
    decision: 'deny',
    rule: 'Bash(git push *)',
  });
  assert.equal(decide(p, { tool: 'Bash', command: 'npm run deploy' }).decision, 'ask');
  assert.equal(decide(p, { tool: 'Bash', command: 'npm run lint' }).decision, 'allow');
  assert.equal(decide(p, { tool: 'Bash', command: 'make' }).decision, 'none');
});

test('a compound command is allowed only when every part is', () => {
  const p = { allow: ['Bash(npm test)'], deny: ['Bash(git push *)'] };
  const call = (command) => decide(p, { tool: 'Bash', command }).decision;
  assert.equal(call('npm test && git push origin main'), 'deny');
  assert.equal(call('npm test && npm test'), 'allow');
  assert.equal(call('npm test && rm -rf build'), 'none');
});

test('a Read deny rule also stops an Edit of the same path', () => {
  const p = { deny: ['Read(./.env)'] };
  assert.equal(decide(p, { tool: 'Edit', path: '.env' }).decision, 'deny');
  assert.equal(decide({ deny: ['Edit(./.env)'] }, { tool: 'Read', path: '.env' }).decision, 'none');
});

test('bare tools, tool globs and MCP names', () => {
  const fetch = { tool: 'WebFetch', url: 'https://x.test/' };
  assert.equal(decide({ ask: ['WebFetch'] }, fetch).decision, 'ask');
  assert.equal(decide({ deny: ['mcp__*'] }, { tool: 'mcp__lab__run' }).decision, 'deny');
  assert.equal(decide({ allow: ['mcp__*'] }, { tool: 'mcp__lab__run' }).decision, 'none');
  assert.equal(decide({ allow: ['mcp__lab'] }, { tool: 'mcp__lab__run' }).decision, 'allow');
  assert.equal(decide({ allow: ['mcp__lab__*'] }, { tool: 'mcp__lab__run' }).decision, 'allow');
  assert.equal(decide({ deny: ['Bash'] }, { tool: 'Bash', command: 'ls' }).decision, 'deny');
});

test('merges the lists of several settings files', () => {
  const merged = mergePermissions(
    { permissions: { allow: ['Bash(npm test)'], deny: ['Read(./.env)'] } },
    { permissions: { allow: ['Bash(ls)'] } },
    {},
  );
  assert.deepEqual(merged, {
    allow: ['Bash(npm test)', 'Bash(ls)'],
    ask: [],
    deny: ['Read(./.env)'],
  });
});

test('flags allow rules that grant too much', () => {
  for (const broad of [
    'Bash',
    'Bash(*)',
    'Bash(git *)',
    'Bash(git:*)',
    'Bash(* --version)',
    'Bash(node *)',
    'Bash(npm run *)',
    'Bash(npx *)',
    'Edit',
    'Edit(//**)',
    'WebFetch',
    'WebFetch(domain:*)',
    'PowerShell(*)',
  ]) {
    assert.notEqual(overBroadAllow(broad), null, broad);
  }
  for (const narrow of [
    'Bash(npm test)',
    'Bash(npm run checkpoint *)',
    'Bash(git log *)',
    'Bash(git diff *)',
    'Read(./docs/**)',
    'WebFetch(domain:code.claude.com)',
  ]) {
    assert.equal(overBroadAllow(narrow), null, narrow);
  }
});
