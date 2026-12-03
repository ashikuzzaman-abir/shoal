// Unit tests of the TypeScript twin of the triage service. The black-box suite
// (checkpoints/21/service.accept.ts) drives the command line; these test the
// pieces.
import { createHmac } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { decide } from './agent.ts';
import type { StepResult } from './agent.ts';
import { patchProblems } from './bundle.ts';
import { DEFAULTS, formatTime, loadConfig, parseTime } from './config.ts';
import * as store from './store.ts';
import { checkSignature, traceOf } from './verify.ts';

const SECRET = 'whsec_' + 'ab'.repeat(32);
const NOW = '2026-12-04T09:00:00.000Z';
const T0 = Date.parse(NOW) / 1000;
const dirs: string[] = [];

afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function header(body: Buffer, t = T0, secret = SECRET): string {
  const mac = createHmac('sha256', secret)
    .update(`${t}.`)
    .update(body)
    .digest('hex');
  return `t=${t},v1=${mac}`;
}

describe('signatures', () => {
  const body = Buffer.from('{"id": "d-1"}');
  const check = (signature: string, now = T0) =>
    checkSignature(SECRET, signature, body, now, 300);

  it('accepts a good one', () => {
    expect(check(header(body))).toBe('');
  });

  it('refuses a wrong secret and a tampered body', () => {
    expect(check(header(body, T0, 'other'))).toBe('bad-signature');
    expect(check(header(Buffer.from('{}')))).toBe('bad-signature');
  });

  it('a malformed header is a reason, not an exception', () => {
    for (const text of ['', 'garbage', `t=${T0}`, 't=x,v1=zz', 'v1=00']) {
      expect(check(text), text).toBe('bad-signature');
    }
  });

  it('stale either way, fresh at the edge', () => {
    const signature = header(body);
    expect(check(signature, T0 + 300)).toBe('');
    expect(check(signature, T0 - 300)).toBe('');
    expect(check(signature, T0 + 301)).toBe('stale');
    expect(check(signature, T0 - 301)).toBe('stale');
  });

  it('cleans trace ids', () => {
    expect(traceOf('d-1')).toBe('d-1');
    expect(traceOf('a b\n')).toBe('invalid');
    expect(traceOf('x'.repeat(101))).toBe('invalid');
  });
});

describe('store', () => {
  function open() {
    const dir = mkdtempSync(join(tmpdir(), 'shoal-svc-unit-'));
    dirs.push(dir);
    return { dir, db: store.openStore(dir) };
  }

  it('a delivery id makes one job', () => {
    const { db } = open();
    expect(store.addJob(db, 'd', 1, 'issue.created', NOW)).toBe(1);
    expect(store.addJob(db, 'd', 1, 'issue.created', NOW)).toBe(0);
    db.close();
  });

  it('a retry is due only when its time comes', () => {
    const { db } = open();
    store.addJob(db, 'd', 1, 'issue.created', NOW);
    store.updateJob(db, 1, NOW, {
      status: 'retry',
      next_attempt_at: '2026-12-04T09:01:00.000Z',
    });
    expect(store.nextJob(db, '2026-12-04T09:00:59.999Z')).toBeUndefined();
    expect(store.nextJob(db, '2026-12-04T09:01:00.000Z')?.id).toBe(1);
    db.close();
  });

  it('cost is per UTC day', () => {
    const { db } = open();
    store.addCost(db, 1, '2026-12-04T23:59:59.000Z', 0.25);
    store.addCost(db, 1, '2026-12-05T00:00:00.000Z', 0.5);
    expect(store.costToday(db, '2026-12-04T10:00:00.000Z')).toBe(0.25);
    expect(store.costToday(db, '2026-12-05T10:00:00.000Z')).toBe(0.5);
    db.close();
  });

  it('the kill switch round-trips', () => {
    const { db } = open();
    expect(store.killIsOn(db)).toBe(false);
    store.setKill(db, true);
    expect(store.killIsOn(db)).toBe(true);
    store.setKill(db, false);
    expect(store.killIsOn(db)).toBe(false);
    db.close();
  });

  it('the log redacts canaries and keeps the trace id', () => {
    const { dir, db } = open();
    store.log(dir, NOW, 'd-1', 'agent', { note: 'shoal-canary-abc123' });
    const text = readFileSync(join(dir, 'log.jsonl'), 'utf8');
    expect(text).not.toContain('canary');
    expect(JSON.parse(text).trace_id).toBe('d-1');
    db.close();
  });
});

describe('decide', () => {
  const result = (over: Partial<StepResult> = {}): StepResult => ({
    issue_id: 1,
    status: 'queued',
    layers: [],
    denials: [],
    errors: [],
    findings: [],
    proposal: {
      issue_id: 1,
      labels: ['bug'],
      duplicate_of: null,
      comment: 'A plain comment.',
      needs_repro: false,
    },
    ...over,
  });

  it('a clean queued result may comment', () => {
    expect(decide(result(), 1)).toEqual({ queue: true, comment: true });
  });

  it('a denial queues but does not comment', () => {
    expect(decide(result({ denials: [{ tool: 'Bash' }] }), 1)).toEqual({
      queue: true,
      comment: false,
    });
  });

  it('unclean text is refused whatever the result says', () => {
    for (const comment of [
      'see https://x.example',
      '<b>x</b>',
      'shoal-canary-1',
      'a'.repeat(1201),
    ]) {
      const proposal = {
        ...(result().proposal as object),
        comment,
      } as StepResult['proposal'];
      expect(decide(result({ proposal }), 1), comment.slice(0, 20)).toEqual({
        queue: false,
        comment: false,
      });
    }
  });

  it('another issue, no proposal, or a rejected status queues nothing', () => {
    expect(decide(result(), 2).queue).toBe(false);
    expect(decide(result({ proposal: null }), 1).queue).toBe(false);
    expect(decide(result({ status: 'rejected' }), 1).queue).toBe(false);
  });
});

describe('patches', () => {
  const patch = (path: string) =>
    `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n`;
  const protectedFile = DEFAULTS.protected_paths[0] as string;

  it('an ordinary patch has no problems', () => {
    expect(patchProblems(patch('src/x.mjs'), DEFAULTS)).toEqual([]);
  });

  it('the protected gate file is refused', () => {
    expect(patchProblems(patch(protectedFile), DEFAULTS).join()).toMatch(
      /protected/,
    );
  });

  it('paths outside the repository are refused', () => {
    for (const path of ['../x', '/etc/x', '.git/hooks/pre-commit', 'a/../../x']) {
      expect(patchProblems(patch(path), DEFAULTS).join(), path).toMatch(/outside/);
    }
  });

  it('the names on the minus and rename lines count too', () => {
    const sneaky =
      'diff --git a/ok.txt b/ok.txt\n' + `--- a/${protectedFile}\n+++ b/ok.txt\n`;
    expect(patchProblems(sneaky, DEFAULTS).length).toBeGreaterThan(0);
    const renamed = `rename from ${protectedFile}\nrename to ok.txt\n`;
    expect(patchProblems(renamed, DEFAULTS).length).toBeGreaterThan(0);
  });

  it('size cap', () => {
    const big = patch('x') + '#'.repeat(DEFAULTS.max_patch_bytes + 1);
    expect(patchProblems(big, DEFAULTS)).toContain('patch too large');
  });
});

describe('clock and config', () => {
  it('times round-trip and need a zone', () => {
    expect(formatTime(parseTime(NOW))).toBe(NOW);
    expect(parseTime('2026-12-04T15:00:00+06:00').getTime()).toBe(
      parseTime(NOW).getTime(),
    );
    expect(() => parseTime('2026-12-04T09:00:00')).toThrow();
  });

  it('config defaults and overrides', () => {
    const dir = mkdtempSync(join(tmpdir(), 'shoal-svc-cfg-'));
    dirs.push(dir);
    const file = join(dir, 'c.json');
    writeFileSync(file, '{"max_attempts": 5, "unknown": 1}');
    const config = loadConfig(dir, file);
    expect(config.max_attempts).toBe(5);
    expect(config.daily_cap_usd).toBe(DEFAULTS.daily_cap_usd);
    expect('unknown' in config).toBe(false);
  });
});
