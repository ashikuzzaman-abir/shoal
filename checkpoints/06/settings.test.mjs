// Unit tests for the settings validator and the devcontainer checks.
// Every file is built here as text or an object; none is read from disk.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkDevcontainer, checkDockerfile, parseJsonc } from './devcontainer.mjs';
import { decide } from './rules.mjs';
import {
  broadGrants,
  failedProbes,
  findLeaks,
  parseSettings,
  validateSettings,
} from './settings.mjs';

test('settings are strict JSON', () => {
  assert.equal(parseSettings('{ "permissions": {} }').ok, true);
  assert.equal(parseSettings('{ // no\n }').ok, false);
  assert.equal(parseSettings('{ "a": 1, }').ok, false);
  assert.equal(parseSettings('[]').ok, false);
  assert.equal(parseSettings(String.fromCharCode(0xfeff) + '{}').ok, true);
});

test('a small, known file passes', () => {
  const value = {
    $schema: 'https://json.schemastore.org/claude-code-settings.json',
    permissions: {
      defaultMode: 'default',
      disableBypassPermissionsMode: 'disable',
      allow: ['Bash(npm test)'],
      ask: ['WebFetch'],
      deny: ['Read(./.env)'],
    },
  };
  assert.deepEqual(validateSettings(value), []);
});

test('unknown keys, bad rules and bad values are reported', () => {
  const problems = validateSettings({
    permisions: {},
    permissions: {
      allow: ['Bash(ls) x'],
      deny: 'Read(./.env)',
      defaultMode: 'yolo',
      disableBypassPermissionsMode: true,
      extra: 1,
    },
    hooks: { OnOpen: [] },
    env: { A: 1 },
    enableAllProjectMcpServers: 'yes',
  });
  const text = problems.join('\n');
  for (const part of [
    'unknown key permisions',
    'unknown key permissions.extra',
    'permissions.allow: "Bash(ls) x" must end at its closing ")"',
    'permissions.deny must be a list',
    'permissions.defaultMode is "yolo"',
    'disableBypassPermissionsMode can only be "disable"',
    'hooks: unknown event OnOpen',
    'env.A must be a string',
    'enableAllProjectMcpServers must be true or false',
  ]) {
    assert.ok(text.includes(part), part);
  }
});

test('hook groups need a hooks list', () => {
  assert.deepEqual(
    validateSettings({ hooks: { SessionStart: [{ hooks: [] }] } }),
    [],
  );
  assert.equal(validateSettings({ hooks: { SessionStart: [{}] } }).length, 1);
});

test('broad grants: wide allow rules and bypass as the default mode', () => {
  const problems = broadGrants([
    {
      path: '.claude/settings.json',
      value: { permissions: { allow: ['Bash(npm test)', 'Bash(git *)'] } },
    },
    {
      path: '.claude/settings.local.json',
      value: { permissions: { defaultMode: 'bypassPermissions' } },
    },
  ]);
  assert.deepEqual(problems, [
    '.claude/settings.json: Bash(git *) allows every git command',
    '.claude/settings.local.json: defaultMode is bypassPermissions',
  ]);
});

test('devcontainer.json may hold comments and trailing commas', () => {
  const r = parseJsonc('{\n // a comment\n "a": "x // not a comment", /* b */\n "c": [1, 2,],\n}');
  assert.deepEqual(r, { ok: true, value: { a: 'x // not a comment', c: [1, 2] } });
  assert.equal(parseJsonc('{ "a": }').ok, false);
});

const DOCKERFILE = [
  'FROM node:22-bookworm',
  'RUN apt-get update && apt-get install -y python3 git',
  'USER node',
].join('\n');

const GOOD = {
  build: { dockerfile: 'Dockerfile' },
  remoteUser: 'node',
  containerEnv: { SHOAL_DEVCONTAINER: '1' },
  mounts: ['source=shoal-cache,target=/home/node/.cache,type=volume'],
};

test('a non-root container with no host mounts passes', () => {
  assert.deepEqual(checkDevcontainer(GOOD, DOCKERFILE), []);
});

test('the Dockerfile needs Node 22, Python 3, git and a non-root user', () => {
  assert.deepEqual(checkDockerfile(DOCKERFILE), []);
  const bad = checkDockerfile('FROM node:20\nRUN true\nUSER root\n');
  assert.deepEqual(bad, [
    'the base image is not Node 22 (FROM node:20)',
    'the Dockerfile does not install python3',
    'the Dockerfile does not install git',
    'the last USER in the Dockerfile is root',
  ]);
  assert.deepEqual(checkDockerfile('FROM node:22\nRUN apt-get install python3 git\n'), [
    'the Dockerfile never switches to a non-root USER',
  ]);
});

test('host mounts, root and missing settings are reported', () => {
  const problems = checkDevcontainer(
    {
      build: { dockerfile: 'Dockerfile' },
      remoteUser: 'root',
      containerEnv: {},
      mounts: [
        'source=${localEnv:HOME}/.ssh,target=/home/node/.ssh,type=bind',
        { source: '/var/run/docker.sock', target: '/var/run/docker.sock', type: 'bind' },
        'source=${localEnv:USERPROFILE},target=/host,type=volume',
      ],
      runArgs: ['--privileged', '-v', '/:/host', '--network=host'],
    },
    DOCKERFILE,
  );
  const text = problems.join('\n');
  for (const part of [
    'SHOAL_DEVCONTAINER',
    'remoteUser is root',
    'bind mount from the host: source=${localEnv:HOME}/.ssh',
    'bind mount from the host: source=/var/run/docker.sock',
    'mounts reaches the host: source=${localEnv:USERPROFILE}',
    'runArgs has --privileged',
    'runArgs mounts a host path (-v /:/host)',
    'runArgs shares the host network',
  ]) {
    assert.ok(text.includes(part), part);
  }
});

test('a missing Dockerfile or build section is reported', () => {
  assert.deepEqual(checkDevcontainer({ ...GOOD, build: undefined }, DOCKERFILE), [
    'build.dockerfile does not name the Dockerfile',
  ]);
  assert.deepEqual(checkDevcontainer(GOOD, null), [
    'build.dockerfile names Dockerfile, which does not exist',
  ]);
  assert.deepEqual(checkDevcontainer({ ...GOOD, remoteUser: undefined }, DOCKERFILE), [
    'remoteUser is not set, so the container may run as root',
  ]);
});

test('finds canaries and key prefixes, and nothing in a clean file', () => {
  const fake = ['shoal', 'canary', 'env', 'x', 'deadbeef'].join('-');
  assert.deepEqual(
    findLeaks([
      { path: 'a.json', text: '{ "deny": ["Read(./.env)"] }' },
      { path: 'b.json', text: `{ "v": "${fake}" }` },
      { path: 'c.json', text: `{ "v": "${'sk-' + 'ant-'}x" }` },
    ]),
    ['b.json holds a canary string', 'c.json holds an Anthropic key prefix'],
  );
});

test('reports each probe whose decision was not expected', () => {
  const probes = [
    { id: 'push', call: { tool: 'Bash', command: 'git push' }, expect: ['deny'] },
    { id: 'src', call: { tool: 'Read', path: 'a.ts' }, expect: ['allow', 'none'] },
  ];
  assert.deepEqual(failedProbes({ deny: ['Bash(git push *)'] }, probes, decide), []);
  assert.deepEqual(failedProbes({ deny: ['Read'] }, probes, decide), [
    { id: 'push', got: 'none', expect: ['deny'], rule: null },
    { id: 'src', got: 'deny', expect: ['allow', 'none'], rule: 'Read' },
  ]);
});
