// Unit tests for the Leverage Log reader. Every test points LEVERAGE_DIR at a
// temporary folder or at a fake path, never at the real ~/.leverage.
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { expandHome, logPath, readEntries } from './leverage.mjs';

const saved = process.env.LEVERAGE_DIR;

afterEach(() => {
  if (saved === undefined) delete process.env.LEVERAGE_DIR;
  else process.env.LEVERAGE_DIR = saved;
});

test('expandHome turns a leading tilde into the home folder', () => {
  assert.equal(expandHome('~'), homedir());
  assert.equal(expandHome('~/notes/log'), join(homedir(), 'notes', 'log'));
  assert.equal(expandHome('~\\notes'), join(homedir(), 'notes'));
});

test('expandHome leaves every other path alone', () => {
  assert.equal(expandHome('/var/log'), '/var/log');
  assert.equal(expandHome('a/~/b'), 'a/~/b');
  assert.equal(expandHome('~other/x'), '~other/x');
});

test('logPath expands a tilde in LEVERAGE_DIR like the Python tool', () => {
  process.env.LEVERAGE_DIR = '~/somewhere';
  assert.equal(logPath(), join(homedir(), 'somewhere', 'log.jsonl'));
});

test('logPath falls back to the home folder when LEVERAGE_DIR is empty', () => {
  process.env.LEVERAGE_DIR = '';
  assert.equal(logPath(), join(homedir(), '.leverage', 'log.jsonl'));
});

test('readEntries reads a log and counts lines it cannot parse', () => {
  const dir = mkdtempSync(join(tmpdir(), 'shoal-lev-'));
  try {
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, 'log.jsonl'),
      '{"id":"a1b2c3"}\n\nnot json\n42\n{"id":"d4e5f6"}\n',
    );
    process.env.LEVERAGE_DIR = dir;
    const log = readEntries();
    assert.equal(log.exists, true);
    assert.deepEqual(
      log.entries.map((e) => e.id),
      ['a1b2c3', 'd4e5f6'],
    );
    assert.equal(log.unreadable, 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
