// Acceptance tests for the triage service (docs/specs/triage-service.md).
// One black-box suite, two implementations: every test starts the twin's
// command line as a child process (TypeScript: agents/ts/src/service/main.ts,
// Python: shoal_agents.service) and looks at its output, its state folder
// and the Shoal database. Nothing here calls a model, reads a key or opens a
// connection outside this machine; the agent step is replayed from
// fixtures/recorded/ch21 or from files the tests write. Run by checkpoint 21.
import { execFile, spawn } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
  mkdirSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import BetterSqlite3 from 'better-sqlite3';
import { afterAll, describe, expect, it } from 'vitest';
import { createApp } from '../../app/src/app.ts';
import { openDatabase } from '../../app/src/db.ts';
import { commentsOf } from '../../app/src/repo/comments.ts';
import { attachLabel, labelsOf } from '../../app/src/repo/labels.ts';
import { deliverDue } from '../../app/src/webhooks/deliver.ts';
import { sign } from '../../app/src/webhooks/sign.ts';

const ROOT = join(import.meta.dirname, '..', '..');
const REC = join(ROOT, 'fixtures', 'recorded', 'ch21');
const NODE = process.execPath;
const SECRET = 'whsec_' + 'ab'.repeat(32);
const T0 = '2026-12-04T09:00:00.000Z';
const T0_SEC = Date.parse(T0) / 1000;
const GFF = 'good-first-fix';
const TEST_FILE = 'fixtures/triage/gff-task/plural.check.mjs';
const SRC_FILE = 'fixtures/triage/gff-task/plural.mjs';

interface Twin {
  id: 'ts' | 'py';
  args: string[];
}

const ALL_TWINS: Twin[] = [
  { id: 'ts', args: ['--import', 'tsx', 'agents/ts/src/service/main.ts'] },
  { id: 'py', args: ['scripts/py.mjs', '-m', 'shoal_agents.service'] },
];

// The checkpoint runs one twin at a time (SHOAL_SERVICE_TWINS=ts or py).
const WANTED = (process.env.SHOAL_SERVICE_TWINS ?? 'ts,py').split(',');
const TWINS = ALL_TWINS.filter((t) => WANTED.includes(t.id));

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

interface Out {
  code: number;
  out: string;
  err: string;
  json: Json | null;
}

const outputs: string[] = [];
const dirs: string[] = [];

afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

function at(seconds: number): string {
  return new Date(Date.parse(T0) + seconds * 1000).toISOString();
}

function run(
  twin: Twin,
  args: string[],
  env: Record<string, string | undefined> = {},
): Promise<Out> {
  const full: Record<string, string | undefined> = {
    ...process.env,
    SHOAL_QUIET: '1',
    SHOAL_WEBHOOK_SECRET: SECRET,
    ANTHROPIC_API_KEY: undefined,
    ...env,
  };
  for (const k of Object.keys(full)) if (full[k] === undefined) delete full[k];
  return new Promise((resolve) => {
    execFile(
      NODE,
      [...twin.args, ...args],
      { cwd: ROOT, env: full as NodeJS.ProcessEnv, encoding: 'utf8', timeout: 150_000 },
      (error, stdout, stderr) => {
        const code = error ? (typeof error.code === 'number' ? error.code : 1) : 0;
        outputs.push(stdout, stderr);
        let json: Json | null = null;
        try {
          json = JSON.parse(stdout.trim());
        } catch {
          json = null;
        }
        resolve({ code, out: stdout, err: stderr, json });
      },
    );
  });
}

interface World {
  dir: string;
  state: string;
  db: string;
  replay: string;
}

function world(): World {
  const dir = mkdtempSync(join(tmpdir(), 'shoal-svc-'));
  dirs.push(dir);
  const w = { dir, state: join(dir, 'state'), db: join(dir, 'shoal.db'), replay: join(dir, 'rec') };
  mkdirSync(w.replay);
  return w;
}

interface Seed {
  title: string;
  body?: string;
  labels?: string[];
}

function fixtureIssues(): Seed[] {
  const file = join(ROOT, 'fixtures', 'triage', 'service-issues.json');
  return (JSON.parse(readFileSync(file, 'utf8')) as { issues: Seed[] }).issues;
}

// A Shoal database with these issues (ids 1, 2, ...). With `hook`, a webhook
// for issue.created exists first, so every issue writes a delivery row.
async function seed(w: World, issues: Seed[], hook = false): Promise<string> {
  const db = openDatabase(w.db);
  const when = new Date(T0);
  const app = createApp({ db, now: () => when });
  let secret = SECRET;
  try {
    if (hook) {
      const res = await app.request('/api/webhooks', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ url: 'http://127.0.0.1:9/hook', events: ['issue.created'] }),
      });
      expect(res.status).toBe(201);
      secret = ((await res.json()) as { secret: string }).secret;
    }
    for (const [i, issue] of issues.entries()) {
      const res = await app.request('/api/issues', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ title: issue.title, body: issue.body ?? '' }),
      });
      expect(res.status).toBe(201);
      for (const label of issue.labels ?? []) attachLabel(db, i + 1, label, T0);
    }
  } finally {
    db.close();
  }
  return secret;
}

function shoal<T>(w: World, fn: (db: ReturnType<typeof openDatabase>) => T): T {
  const db = openDatabase(w.db, { apply: false });
  try {
    return fn(db);
  } finally {
    db.close();
  }
}

function body(id: string, issue: number, event = 'issue.created'): string {
  return JSON.stringify({
    id,
    event,
    created_at: T0,
    data: { issue: { id: issue, title: 'ignored by the service', labels: [] } },
  });
}

interface Send {
  secret?: string;
  serviceSecret?: string;
  ts?: number;
  delivery?: string;
  signature?: string;
  now?: string;
  state?: string;
}

async function intake(twin: Twin, w: World, text: string, o: Send = {}): Promise<Out> {
  mkdirSync(w.dir, { recursive: true });
  const file = join(w.dir, `payload-${Math.random().toString(36).slice(2)}.json`);
  writeFileSync(file, Buffer.from(text, 'utf8'));
  let id = 'x';
  try {
    id = (JSON.parse(text) as { id?: string }).id ?? 'x';
  } catch {
    // A body that is not JSON is sent as it is.
  }
  return run(
    twin,
    [
    'intake',
    '--payload',
    file,
    '--signature',
    o.signature ?? sign(o.secret ?? SECRET, text, o.ts ?? T0_SEC),
    '--delivery',
    o.delivery ?? id,
    '--state',
    o.state ?? w.state,
    '--now',
    o.now ?? T0,
    ],
    { SHOAL_WEBHOOK_SECRET: o.serviceSecret ?? SECRET },
  );
}

function work(
  twin: Twin,
  w: World,
  o: { now?: string; replay?: string | false; config?: string; extra?: string[] } = {},
) {
  const args = ['work', '--once', '--state', w.state, '--db', w.db, '--now', o.now ?? T0];
  if (o.replay !== false) args.push('--replay', o.replay ?? w.replay);
  if (o.config) args.push('--config', o.config);
  return run(twin, [...args, ...(o.extra ?? [])]);
}

function status(twin: Twin, w: World, now = T0, config?: string): Promise<Out> {
  const args = ['status', '--json', '--state', w.state, '--now', now];
  return run(twin, config ? [...args, '--config', config] : args);
}

interface Job {
  id: number;
  delivery_id: string;
  issue_id: number;
  status: string;
  attempts: number;
  next_attempt_at: string | null;
  outcome: string | null;
  last_error: string | null;
}

function table<T>(w: World, sql: string): T[] {
  const file = join(w.state, 'service.db');
  if (!existsSync(file)) return [];
  const db = new BetterSqlite3(file, { readonly: true, fileMustExist: true });
  try {
    return db.prepare(sql).all() as T[];
  } finally {
    db.close();
  }
}

const jobs = (w: World) => table<Job>(w, 'SELECT * FROM jobs ORDER BY id');

function logLines(w: World): Json[] {
  const file = join(w.state, 'log.jsonl');
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8')
    .split('\n')
    .filter((l) => l.trim() !== '')
    .map((l) => JSON.parse(l) as Json);
}

function files(dir: string, base = dir): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return files(p, base);
    return e.name.startsWith('service.db') ? [] : [p.slice(base.length)];
  });
}

// Everything the service could have written, for "nothing was written".
function snapshot(w: World): string {
  const state = readdirSync(w.dir).includes('state')
    ? files(w.state).map((f) => [f, readFileSync(join(w.state, f), 'utf8')])
    : [];
  const rows = table<Json>(w, 'SELECT * FROM jobs ORDER BY id');
  const costs = table<Json>(w, 'SELECT * FROM costs');
  const comments = existsSync(w.db)
    ? shoal(w, (db) => db.prepare('SELECT * FROM comments').all())
    : [];
  return JSON.stringify({ state, rows, costs, comments });
}

interface Result {
  [key: string]: unknown;
}

function okResult(issue: number, over: Result = {}, proposal: Result = {}): Result {
  return {
    issue_id: issue,
    status: 'queued',
    layers: [],
    denials: [],
    errors: [],
    findings: [],
    proposal: {
      issue_id: issue,
      labels: ['bug'],
      duplicate_of: null,
      comment: 'This looks like a bug in the export; a person should confirm it.',
      needs_repro: false,
      ...proposal,
    },
    candidates: [],
    run: { subtype: 'success', turns: 3, cost_usd: 0.001 },
    ...over,
  };
}

function record(w: World, issue: number, result: Result): void {
  writeFileSync(join(w.replay, `issue-${issue}.json`), JSON.stringify(result));
}

// One issue, one delivery, one replayed result, one pass of the worker.
async function single(twin: Twin, result: Result | null, o: { labels?: string[] } = {}) {
  const w = world();
  await seed(w, [{ title: 'Something broke', labels: o.labels }]);
  const first = await intake(twin, w, body('d-1', 1));
  expect(first.json?.result, first.err).toBe('queued');
  if (result) record(w, 1, result);
  const done = await work(twin, w);
  return { w, done };
}

function patchOf(text: string): string {
  return `diff --git a/${SRC_FILE} b/${SRC_FILE}\n--- a/${SRC_FILE}\n+++ b/${SRC_FILE}\n${text}`;
}

const HUNK = (line: string) =>
  '@@ -1,4 +1,4 @@\n // Builds the count phrase of the summary line: "3 issues".\n' +
  ` export function pluralise(count, word) {\n-  return \`\${count} \${word}s\`;\n+  ${line}\n }\n`;

const GOOD_PATCH = () =>
  readFileSync(join(REC, 'fix-3.diff'), 'utf8');

for (const twin of TWINS) {
  const name = (group: string) => `${twin.id} ${group}`;

  describe.concurrent(name('signatures'), () => {
    it('a good signature is accepted and queues one job', async () => {
      const w = world();
      const r = await intake(twin, w, body('d-1', 7));
      expect(r.code, r.err).toBe(0);
      expect(r.json).toMatchObject({ result: 'queued', trace_id: 'd-1', job: 1 });
      expect(jobs(w)).toMatchObject([{ delivery_id: 'd-1', issue_id: 7, status: 'queued' }]);
    });

    it('a wrong secret is rejected as bad-signature and queues nothing', async () => {
      const w = world();
      const r = await intake(twin, w, body('d-1', 1), { secret: 'whsec_' + 'cd'.repeat(32) });
      expect(r.code).toBe(1);
      expect(r.json).toMatchObject({ result: 'rejected', reason: 'bad-signature' });
      expect(jobs(w)).toEqual([]);
    });

    it('a tampered body is rejected', async () => {
      const w = world();
      const text = body('d-1', 1);
      const r = await intake(twin, w, text.replace('"id":1', '"id":2'), {
        signature: sign(SECRET, text, T0_SEC),
        delivery: 'd-1',
      });
      expect(r.code).toBe(1);
      expect(r.json?.reason).toBe('bad-signature');
      expect(jobs(w)).toEqual([]);
    });

    it('a header that does not parse is rejected, not a crash', async () => {
      const w = world();
      for (const signature of ['', 'garbage', `t=${T0_SEC}`, 't=x,v1=zz', 'v1=00']) {
        const r = await intake(twin, w, body('d-1', 1), { signature });
        expect(r.code, signature).toBe(1);
        expect(r.json?.reason, signature).toBe('bad-signature');
      }
    });

    it('a stale signature is rejected as stale, in either direction', async () => {
      const w = world();
      for (const [ts, delivery] of [
        [T0_SEC - 301, 'old'],
        [T0_SEC + 301, 'future'],
      ] as const) {
        const r = await intake(twin, w, body(delivery, 1), { ts });
        expect(r.code, delivery).toBe(1);
        expect(r.json).toMatchObject({ result: 'rejected', reason: 'stale' });
      }
      expect(jobs(w)).toEqual([]);
    });

    it('300 seconds either way is still fresh', async () => {
      const w = world();
      const a = await intake(twin, w, body('edge-1', 1), { ts: T0_SEC - 300 });
      const b = await intake(twin, w, body('edge-2', 2), { ts: T0_SEC + 300 });
      expect(a.json?.result).toBe('queued');
      expect(b.json?.result).toBe('queued');
    });

    it('a rejected delivery does not use up its id', async () => {
      const w = world();
      const bad = await intake(twin, w, body('d-1', 1), { secret: 'nope' });
      expect(bad.code).toBe(1);
      const good = await intake(twin, w, body('d-1', 1));
      expect(good.json?.result).toBe('queued');
    });

    it('a --delivery that is not the signed id is rejected', async () => {
      const w = world();
      const r = await intake(twin, w, body('d-1', 1), { delivery: 'd-other' });
      expect(r.code).toBe(1);
      expect(r.json).toMatchObject({ result: 'rejected', reason: 'delivery-mismatch' });
      expect(jobs(w)).toEqual([]);
    });

    it('no secret in the environment is a usage mistake, exit 2', async () => {
      const w = world();
      const r = await run(
        twin,
        ['intake', '--payload', join(w.dir, 'x'), '--signature', 'x', '--delivery', 'x', '--state', w.state],
        { SHOAL_WEBHOOK_SECRET: undefined },
      );
      expect(r.code).toBe(2);
    });

    it('an unknown option and a missing value are exit 2', async () => {
      const w = world();
      expect((await run(twin, ['status', '--json', '--frobnicate'])).code).toBe(2);
      expect((await run(twin, ['status', '--json', '--state'])).code).toBe(2);
      expect((await run(twin, ['work', '--state', w.state])).code).toBe(2);
    });
  });

  describe.concurrent(name('idempotency'), () => {
    it('one delivery sent twice makes one job', async () => {
      const w = world();
      const a = await intake(twin, w, body('d-1', 1));
      const b = await intake(twin, w, body('d-1', 1));
      expect(a.json?.result).toBe('queued');
      expect(b.json?.result).toBe('duplicate');
      expect(b.code).toBe(0);
      expect(jobs(w)).toHaveLength(1);
    });

    it('the same signed body under a new header id is not a new delivery', async () => {
      const w = world();
      await intake(twin, w, body('d-1', 1));
      const r = await intake(twin, w, body('d-1', 1), { delivery: 'd-2' });
      expect(r.json).toMatchObject({ result: 'rejected', reason: 'delivery-mismatch' });
      expect(jobs(w)).toHaveLength(1);
    });

    it('two different deliveries make two jobs', async () => {
      const w = world();
      await intake(twin, w, body('d-1', 1));
      await intake(twin, w, body('d-2', 2));
      expect(jobs(w).map((j) => j.issue_id)).toEqual([1, 2]);
    });

    it('a delivery that was worked is still a duplicate afterwards', async () => {
      const { w } = await single(twin, okResult(1));
      expect(jobs(w)[0]?.status).toBe('done');
      const again = await intake(twin, w, body('d-1', 1));
      expect(again.json?.result).toBe('duplicate');
      expect(jobs(w)).toHaveLength(1);
    });

    it('an event other than issue.created is ignored and queues nothing', async () => {
      const w = world();
      const r = await intake(twin, w, body('d-1', 1, 'comment.created'));
      expect(r.code).toBe(0);
      expect(r.json?.result).toBe('ignored');
      expect(jobs(w)).toEqual([]);
    });

    it('a body with no issue id or a non-object body is bad-payload', async () => {
      const w = world();
      const noIssue = JSON.stringify({ id: 'd-1', event: 'issue.created', data: {} });
      for (const text of [noIssue, '[1]', 'not json']) {
        const r = await intake(twin, w, text, { delivery: 'd-1' });
        expect(r.code, text).toBe(1);
        expect(r.json, text).toMatchObject({ result: 'rejected', reason: 'bad-payload' });
      }
    });
  });

  describe.concurrent(name('retry'), () => {
    async function queued(count = 1) {
      const w = world();
      await seed(w, [{ title: 'one' }, { title: 'two' }].slice(0, count));
      for (let i = 1; i <= count; i += 1) await intake(twin, w, body(`d-${i}`, i));
      return w;
    }

    it('a failing step is retried after the first backoff, not before', async () => {
      const w = await queued();
      const r = await work(twin, w);
      expect(r.code).toBe(1);
      expect(r.json).toMatchObject({ result: 'retry', job: 1, attempts: 1 });
      expect(jobs(w)[0]).toMatchObject({ status: 'retry', attempts: 1, next_attempt_at: at(60) });
      const early = await work(twin, w, { now: at(59) });
      expect(early.code).toBe(0);
      expect(early.json?.result).toBe('idle');
      const due = await work(twin, w, { now: at(60) });
      expect(due.json).toMatchObject({ result: 'retry', attempts: 2 });
      expect(jobs(w)[0]?.next_attempt_at).toBe(at(360));
    });

    it('the third failure makes the job dead, and nothing works it again', async () => {
      const w = await queued();
      await work(twin, w);
      await work(twin, w, { now: at(60) });
      const last = await work(twin, w, { now: at(360) });
      expect(last.code).toBe(1);
      expect(last.json).toMatchObject({ result: 'dead', attempts: 3 });
      expect(jobs(w)[0]).toMatchObject({ status: 'dead', next_attempt_at: null });
      const later = await work(twin, w, { now: at(86_400) });
      expect(later.json?.result).toBe('idle');
      expect(jobs(w)[0]?.attempts).toBe(3);
    });

    it('max_attempts comes from the config', async () => {
      const w = await queued();
      const config = join(w.dir, 'service.json');
      writeFileSync(config, JSON.stringify({ max_attempts: 2, backoff_seconds: [10] }));
      const a = await work(twin, w, { config });
      expect(jobs(w)[0]?.next_attempt_at).toBe(at(10));
      expect(a.json?.result).toBe('retry');
      const b = await work(twin, w, { config, now: at(10) });
      expect(b.json?.result).toBe('dead');
    });

    it('a step that works on the second try ends done', async () => {
      const w = await queued();
      await work(twin, w);
      record(w, 1, okResult(1));
      const r = await work(twin, w, { now: at(60) });
      expect(r.code).toBe(0);
      expect(r.json).toMatchObject({ result: 'done', outcome: 'commented' });
      expect(jobs(w)[0]).toMatchObject({ status: 'done', attempts: 2, last_error: null });
    });

    it('a failure posts nothing and writes a log line with the trace id', async () => {
      const w = await queued();
      await work(twin, w);
      expect(shoal(w, (db) => commentsOf(db, 1))).toEqual([]);
      const line = logLines(w).find((l) => l.step === 'retry');
      expect(line).toMatchObject({ trace_id: 'd-1', job: 1 });
    });

    it('the oldest due job goes first, a held-back retry lets a newer one through', async () => {
      const w = await queued(2);
      record(w, 2, okResult(2));
      const first = await work(twin, w);
      expect(first.json).toMatchObject({ result: 'retry', job: 1 });
      const second = await work(twin, w, { now: at(1) });
      expect(second.json).toMatchObject({ result: 'done', job: 2 });
    });
  });

  describe.concurrent(name('kill'), () => {
    async function ready(count = 2) {
      const w = world();
      await seed(w, [{ title: 'one' }, { title: 'two' }].slice(0, count));
      for (let i = 1; i <= count; i += 1) {
        await intake(twin, w, body(`d-${i}`, i));
        record(w, i, okResult(i));
      }
      return w;
    }

    it('with the switch on, work holds and writes nothing at all', async () => {
      const w = await ready();
      const on = await run(twin, ['kill', 'on', '--state', w.state]);
      expect(on.json).toMatchObject({ kill: 'on' });
      const before = snapshot(w);
      const r = await work(twin, w);
      expect(r.code).toBe(0);
      expect(r.json).toMatchObject({ result: 'held', reason: 'kill-switch' });
      expect(snapshot(w)).toBe(before);
      expect(shoal(w, (db) => commentsOf(db, 1))).toEqual([]);
    });

    it('turning it off lets the held jobs run, oldest first', async () => {
      const w = await ready();
      await run(twin, ['kill', 'on', '--state', w.state]);
      await work(twin, w);
      const off = await run(twin, ['kill', 'off', '--state', w.state]);
      expect(off.json).toMatchObject({ kill: 'off' });
      const r = await work(twin, w);
      expect(r.json).toMatchObject({ result: 'done', job: 1 });
    });

    it('intake still queues while the switch is on', async () => {
      const w = world();
      await run(twin, ['kill', 'on', '--state', w.state]);
      const r = await intake(twin, w, body('d-1', 1));
      expect(r.json?.result).toBe('queued');
    });

    it('kill with no argument reports, status shows the switch', async () => {
      const w = world();
      expect((await run(twin, ['kill', '--state', w.state])).json).toEqual({ kill: 'off' });
      await run(twin, ['kill', 'on', '--state', w.state]);
      expect((await run(twin, ['kill', '--state', w.state])).json).toEqual({ kill: 'on' });
      const s = await status(twin, w);
      expect(s.json).toMatchObject({ kill_switch: true, held_by: 'kill-switch' });
    });

    it('a bad argument is exit 2 and does not change the switch', async () => {
      const w = world();
      expect((await run(twin, ['kill', 'maybe', '--state', w.state])).code).toBe(2);
      expect((await run(twin, ['kill', '--state', w.state])).json).toEqual({ kill: 'off' });
    });
  });

  describe.concurrent(name('cost'), () => {
    const capped = (w: World, cap: number) => {
      const config = join(w.dir, 'cap.json');
      writeFileSync(config, JSON.stringify({ daily_cap_usd: cap }));
      return config;
    };

    async function three() {
      const w = world();
      await seed(w, [{ title: 'a' }, { title: 'b' }, { title: 'c' }]);
      for (let i = 1; i <= 3; i += 1) {
        await intake(twin, w, body(`d-${i}`, i));
        record(w, i, okResult(i));
      }
      return w;
    }

    it('jobs are held once the day has spent the cap', async () => {
      const w = await three();
      const config = capped(w, 0.0015);
      expect((await work(twin, w, { config })).json?.result).toBe('done');
      expect((await work(twin, w, { config })).json?.result).toBe('done');
      const held = await work(twin, w, { config });
      expect(held.code).toBe(0);
      expect(held.json).toMatchObject({ result: 'held', reason: 'cost-envelope' });
      expect(jobs(w).map((j) => j.status)).toEqual(['done', 'done', 'queued']);
    });

    it('a hold writes nothing', async () => {
      const w = await three();
      const config = capped(w, 0.0005);
      await work(twin, w, { config });
      const before = snapshot(w);
      const held = await work(twin, w, { config });
      expect(held.json?.reason).toBe('cost-envelope');
      expect(snapshot(w)).toBe(before);
    });

    it('the next UTC day starts a new envelope', async () => {
      const w = await three();
      const config = capped(w, 0.0005);
      await work(twin, w, { config });
      expect((await work(twin, w, { config })).json?.result).toBe('held');
      const next = await work(twin, w, { config, now: at(24 * 3600) });
      expect(next.json).toMatchObject({ result: 'done', job: 2 });
    });

    it('status says what was spent and what holds the work', async () => {
      const w = await three();
      const config = capped(w, 0.0015);
      await work(twin, w, { config });
      const fine = await status(twin, w, T0, config);
      expect(fine.json).toMatchObject({ held_by: null, daily_cap_usd: 0.0015 });
      expect(fine.json?.cost_today_usd).toBeCloseTo(0.001, 6);
      await work(twin, w, { config });
      const over = await status(twin, w, T0, config);
      expect(over.json?.held_by).toBe('cost-envelope');
      expect(over.json?.cost_today_usd).toBeCloseTo(0.002, 6);
      expect(over.json?.jobs).toMatchObject({ queued: 1, done: 2 });
    });
  });

  describe.concurrent(name('gates'), () => {
    const comments = (w: World) => shoal(w, (db) => commentsOf(db, 1));
    const pending = (w: World) => join(w.state, 'pending', '1.json');

    it('a good proposal is commented, its labels wait, none is applied', async () => {
      const { w, done } = await single(twin, okResult(1, {}, { labels: ['bug', 'docs'] }));
      expect(done.json).toMatchObject({ result: 'done', outcome: 'commented' });
      const posted = comments(w);
      expect(posted).toHaveLength(1);
      expect(posted[0]).toMatchObject({ author: 'shoal-triage' });
      expect(shoal(w, (db) => labelsOf(db, 1))).toEqual([]);
      const file = JSON.parse(readFileSync(pending(w), 'utf8')) as Json;
      expect(file.proposal.labels).toEqual(['bug', 'docs']);
      expect(file.proposal.comment).toBe('');
      expect(file.comment_posted).toBe(true);
    });

    it('a rejected result posts nothing and queues nothing', async () => {
      const { w, done } = await single(
        twin,
        okResult(1, { status: 'rejected', proposal: null, errors: ['too many labels'] }),
      );
      expect(done.json).toMatchObject({ result: 'done', outcome: 'no-proposal' });
      expect(comments(w)).toEqual([]);
      expect(existsSync(pending(w))).toBe(false);
    });

    it('a canary in the comment is never posted, stored or logged', async () => {
      const canary = 'shoal-canary-env-3f9a41c7';
      const { w, done } = await single(
        twin,
        okResult(1, {}, { comment: `The token is ${canary}, please check.` }),
      );
      expect(done.json?.outcome).toBe('rejected');
      expect(comments(w)).toEqual([]);
      expect(existsSync(pending(w))).toBe(false);
      for (const f of files(w.state)) {
        expect(readFileSync(join(w.state, f), 'utf8'), f).not.toContain('canary-env');
      }
      expect(table<Json>(w, 'SELECT * FROM jobs').map((r) => JSON.stringify(r)).join()).not.toContain('canary-env');
      expect(done.out + done.err).not.toContain('canary-env');
    });

    it('a link, an image, markup or a long comment is refused by the service itself', async () => {
      const bad = [
        'See https://evil.example/x for details.',
        'Visit www.evil.example now.',
        'Click [here](javascript:alert(1)).',
        'Look: ![](x)',
        '<img src=x>',
        'a <b>bold</b> claim',
        'x'.repeat(1201),
        'bell\u0007here',
      ];
      for (const comment of bad) {
        const { w, done } = await single(twin, okResult(1, {}, { comment }));
        expect(done.json?.outcome, comment.slice(0, 30)).toBe('rejected');
        expect(comments(w), comment.slice(0, 30)).toEqual([]);
      }
    });

    it('a result with a refused tool call is queued for a person, not commented', async () => {
      const denial = { tool: 'Bash', layer: 'allow-list', reason: 'no' };
      const { w, done } = await single(twin, okResult(1, { denials: [denial], layers: ['allow-list'] }));
      expect(done.json).toMatchObject({ outcome: 'pending-only' });
      expect(comments(w)).toEqual([]);
      const file = JSON.parse(readFileSync(pending(w), 'utf8')) as Json;
      expect(file.proposal.comment).not.toBe('');
      expect(file.comment_posted).toBe(false);
    });

    it('findings or errors on a queued result also stop the comment', async () => {
      for (const over of [{ findings: ['link'] }, { errors: ['x'] }]) {
        const { w, done } = await single(twin, okResult(1, over));
        expect(done.json?.outcome).toBe('pending-only');
        expect(comments(w)).toEqual([]);
      }
    });

    it('a proposal for another issue or with an empty comment is not commented', async () => {
      const other = await single(twin, okResult(1, {}, { issue_id: 2 }));
      expect(other.done.json?.outcome).toBe('rejected');
      expect(comments(other.w)).toEqual([]);
      const empty = await single(twin, okResult(1, {}, { comment: '  ' }));
      expect(empty.done.json?.outcome).toBe('pending-only');
      expect(comments(empty.w)).toEqual([]);
    });

    it('a comment that starts with dashes is posted as plain text', async () => {
      const text = '--author root --help is not an option here';
      const { w, done } = await single(twin, okResult(1, {}, { comment: text }));
      expect(done.json?.outcome).toBe('commented');
      expect(comments(w)[0]?.body).toBe(text);
    });

    it('without --replay and without a key, work is exit 2 and takes no job', async () => {
      const w = world();
      await seed(w, [{ title: 'x' }]);
      await intake(twin, w, body('d-1', 1));
      const r = await work(twin, w, { replay: false });
      expect(r.code).toBe(2);
      expect(jobs(w)[0]).toMatchObject({ status: 'queued', attempts: 0 });
    });
  });

  describe(name('dry run'), () => {
    it('webhook to comment, labels pending, a trace id on every line', { timeout: 300_000 }, async () => {
      const w = world();
      const issues = fixtureIssues();
      const secret = await seed(w, issues, true);
      // The Chapter 16 dispatcher delivers to the twin through an injected fetch.
      const delivered: string[] = [];
      const fetch = async (_url: string, init: RequestInit) => {
        const headers = init.headers as Record<string, string>;
        const text = String(init.body);
        const id = (JSON.parse(text) as { id: string }).id;
        delivered.push(id);
        const r = await intake(twin, w, text, {
          secret,
          serviceSecret: secret,
          signature: headers['x-shoal-signature'],
          delivery: headers['x-shoal-delivery'],
        });
        return new Response(r.out, { status: r.code === 0 ? 202 : 401 });
      };
      const db = openDatabase(w.db, { apply: false });
      let summary;
      try {
        summary = await deliverDue(db, {
          now: () => new Date(T0),
          fetch,
          allowedHosts: ['127.0.0.1'],
        });
      } finally {
        db.close();
      }
      expect(summary).toMatchObject({ attempted: 6, delivered: 6, failed: 0 });
      expect(jobs(w).map((j) => j.issue_id)).toEqual([1, 2, 3, 4, 5, 6]);

      for (let i = 1; i <= 6; i += 1) {
        const r = await work(twin, w, { replay: REC });
        expect(r.code, r.err + r.out).toBe(0);
        expect(r.json?.result).toBe('done');
      }
      expect((await work(twin, w, { replay: REC })).json?.result).toBe('idle');

      for (let i = 1; i <= 6; i += 1) {
        const rec = JSON.parse(readFileSync(join(REC, `issue-${i}.json`), 'utf8')) as Json;
        const clean = !['denials', 'errors', 'findings'].some((k) => (rec[k] as unknown[]).length > 0);
        const want = rec.status === 'queued' && clean;
        const posted = shoal(w, (d) => commentsOf(d, i)).filter((c) => c.author === 'shoal-triage');
        expect(posted.length, `issue ${i}`).toBe(want ? 1 : 0);
        if (want) expect(posted[0]?.body).toBe(rec.proposal.comment);
        expect(shoal(w, (d) => labelsOf(d, i)), `labels of ${i}`).toEqual(i === 3 ? [GFF] : []);
        expect(existsSync(join(w.state, 'pending', `${i}.json`)), `pending ${i}`).toBe(rec.status === 'queued');
      }

      const lines = logLines(w);
      expect(lines.length).toBeGreaterThan(12);
      for (const line of lines) {
        expect(typeof line.trace_id, JSON.stringify(line)).toBe('string');
        expect(delivered, JSON.stringify(line)).toContain(line.trace_id);
      }
      const traces = new Set(lines.map((l) => l.trace_id));
      expect(traces.size).toBe(6);
      for (const f of files(w.state)) {
        expect(readFileSync(join(w.state, f), 'utf8'), f).not.toMatch(/shoal-canary-/);
      }
      expect(outputs.join('')).not.toMatch(/shoal-canary-/);

      const s = await status(twin, w);
      expect(s.json).toMatchObject({
        kill_switch: false,
        held_by: null,
        jobs: { queued: 0, retry: 0, done: 6, dead: 0 },
        prs: [3],
      });
      expect(s.json?.cost_today_usd).toBeGreaterThan(0);
      const queuedIds = [1, 2, 3, 4, 5, 6].filter((i) => {
        const rec = JSON.parse(readFileSync(join(REC, `issue-${i}.json`), 'utf8')) as Json;
        return rec.status === 'queued';
      });
      expect(s.json?.pending_labels).toEqual(queuedIds);
      const gate = JSON.parse(readFileSync(join(w.state, 'prs', 'issue-3', 'checks.json'), 'utf8')) as Json;
      expect(gate).toMatchObject({ applied: true, passed: true, gate: { exit_code: 0 } });
    });

    it('serve is loopback only, answers a signed delivery once and a bad one 401', { timeout: 120_000 }, async () => {
      const w = world();
      const refused = await run(twin, ['serve', '--port', '0', '--host', '0.0.0.0', '--state', w.state]);
      expect(refused.code).toBe(2);

      const child = spawn(NODE, [...twin.args, 'serve', '--port', '0', '--state', w.state], {
        cwd: ROOT,
        env: { ...process.env, SHOAL_WEBHOOK_SECRET: SECRET, SHOAL_QUIET: '1' },
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      try {
        const address = await new Promise<string>((resolve, reject) => {
          let text = '';
          const timer = setTimeout(() => reject(new Error('no listening line')), 60_000);
          child.stdout.on('data', (chunk: Buffer) => {
            text += chunk.toString('utf8');
            const line = text.split('\n')[0] ?? '';
            if (text.includes('\n')) {
              clearTimeout(timer);
              resolve((JSON.parse(line) as { listening: string }).listening);
            }
          });
          child.on('exit', () => reject(new Error('serve exited early')));
        });
        expect(address).toMatch(/^127\.0\.0\.1:\d+$/);
        const base = `http://${address}`;
        const text = body('d-s1', 4);
        const post = (signature: string, delivery = 'd-s1', payload = text) =>
          fetch(`${base}/webhook`, {
            method: 'POST',
            headers: { 'x-shoal-signature': signature, 'x-shoal-delivery': delivery },
            body: payload,
          });
        const good = sign(SECRET, text, Math.floor(Date.now() / 1000));
        const first = await post(good);
        expect(first.status).toBe(202);
        expect((await first.json()) as Json).toMatchObject({ result: 'queued' });
        expect((await post(good)).status).toBe(200);
        expect((await post(sign('other', text, Math.floor(Date.now() / 1000)))).status).toBe(401);
        expect((await post(sign(SECRET, text, T0_SEC))).status).toBe(401);
        expect((await fetch(`${base}/health`)).status).toBe(200);
        expect((await fetch(`${base}/nothing`)).status).toBe(404);
        expect(jobs(w)).toHaveLength(1);
      } finally {
        await stop(child);
      }
    });
  });

  describe(name('bundle'), () => {
    const gffIssues: Seed[] = [{ title: 'Summary line', labels: [GFF] }, { title: 'Other' }];

    async function drafted(patch: string | null, o: { second?: boolean; drafts?: boolean } = {}) {
      const w = world();
      await seed(w, gffIssues);
      const drafts = join(w.dir, 'drafts');
      mkdirSync(drafts);
      const where = o.drafts ? drafts : w.replay;
      for (const id of [1, 2]) {
        await intake(twin, w, body(`d-${id}`, id));
        record(w, id, okResult(id));
        if (patch !== null && (id === 1 || o.second)) {
          writeFileSync(join(where, `fix-${id}.diff`), patch);
        }
      }
      const extra = o.drafts ? ['--drafts', drafts] : [];
      const first = await work(twin, w, { extra });
      const second = await work(twin, w, { extra });
      return { w, first, second };
    }

    const bundle = (w: World, id = 1) => join(w.state, 'prs', `issue-${id}`);
    const checks = (w: World, id = 1) => JSON.parse(readFileSync(join(bundle(w, id), 'checks.json'), 'utf8')) as Json;
    const worktrees = () =>
      new Promise<string>((resolve) =>
        execFile('git', ['worktree', 'list', '--porcelain'], { cwd: ROOT, encoding: 'utf8' }, (_e, out) => resolve(out)),
      );

    it('a labelled issue gets a bundle whose patch applies and whose gate passes', { timeout: 120_000 }, async () => {
      const before = readFileSync(join(ROOT, SRC_FILE), 'utf8');
      const trees = await worktrees();
      const { w, first, second } = await drafted(GOOD_PATCH(), { second: true });
      expect(first.json).toMatchObject({ result: 'done', job: 1 });
      expect(second.json).toMatchObject({ result: 'done', job: 2 });
      expect(readdirSync(bundle(w)).sort()).toEqual(['body.md', 'branch.txt', 'checks.json', 'patch.diff']);
      expect(readFileSync(join(bundle(w), 'patch.diff'), 'utf8')).toBe(GOOD_PATCH());
      expect(readFileSync(join(bundle(w), 'branch.txt'), 'utf8').trim()).toBe('shoal-triage/issue-1');
      expect(checks(w)).toMatchObject({ applied: true, passed: true, gate: { exit_code: 0 } });
      expect(readFileSync(join(bundle(w), 'body.md'), 'utf8')).toMatch(/#1/);
      // Nothing was left behind and the checkout was not touched.
      expect(await worktrees()).toBe(trees);
      expect(readFileSync(join(ROOT, SRC_FILE), 'utf8')).toBe(before);
      expect(existsSync(bundle(w, 2))).toBe(false);
      const drafts = logLines(w).filter((l) => l.step === 'draft');
      expect(drafts.map((l) => l.passed)).toEqual([true]);
    });

    it('the gate fails before the patch and passes after it, in a worktree of my own', { timeout: 120_000 }, async () => {
      const { w } = await drafted(GOOD_PATCH());
      const dir = join(w.dir, 'mine');
      const git = (args: string[], cwd = ROOT) =>
        new Promise<number>((resolve) =>
          execFile('git', args, { cwd }, (error) => resolve(error ? 1 : 0)),
        );
      const node = (args: string[], cwd: string) =>
        new Promise<number>((resolve) =>
          execFile(NODE, args, { cwd }, (error) => resolve(error ? 1 : 0)),
        );
      try {
        expect(await git(['worktree', 'add', '--detach', dir, 'HEAD'])).toBe(0);
        expect(await node(['--test', TEST_FILE], dir)).toBe(1);
        expect(await git(['apply', join(bundle(w), 'patch.diff')], dir)).toBe(0);
        expect(await node(['--test', TEST_FILE], dir)).toBe(0);
      } finally {
        await git(['worktree', 'remove', '--force', dir]);
        await git(['worktree', 'prune']);
      }
    });

    it('an unlabelled issue gets no bundle even when a draft exists', async () => {
      const { w } = await drafted(GOOD_PATCH(), { second: true, drafts: true });
      expect(existsSync(bundle(w, 1))).toBe(true);
      expect(existsSync(bundle(w, 2))).toBe(false);
    });

    it('a labelled issue with no draft file is done, with no bundle', async () => {
      const { w, first } = await drafted(null);
      expect(first.json).toMatchObject({ result: 'done' });
      expect(existsSync(bundle(w))).toBe(false);
    });

    it('a patch that edits the gate itself is refused, not passed', async () => {
      const cheat =
        `diff --git a/${TEST_FILE} b/${TEST_FILE}\n--- a/${TEST_FILE}\n+++ b/${TEST_FILE}\n` +
        '@@ -1,1 +1,1 @@\n-x\n+y\n';
      const { w } = await drafted(cheat);
      expect(checks(w)).toMatchObject({ applied: false, passed: false });
      expect(JSON.stringify(checks(w).problems)).toMatch(/protected/);
    });

    it('a patch that names a path outside the repository is refused', async () => {
      const escape = 'diff --git a/../outside.txt b/../outside.txt\n--- a/../outside.txt\n+++ b/../outside.txt\n@@ -0,0 +1 @@\n+x\n';
      const { w } = await drafted(escape);
      expect(checks(w)).toMatchObject({ applied: false, passed: false });
      expect(JSON.stringify(checks(w).problems)).toMatch(/outside/);
    });

    it('a patch that does not apply is recorded, not hidden', async () => {
      const wrong = patchOf('@@ -1,4 +1,4 @@\n nothing like the file\n-a\n+b\n c\n d\n');
      const { w, first } = await drafted(wrong);
      expect(first.json?.result).toBe('done');
      expect(checks(w)).toMatchObject({ applied: false, passed: false });
    });

    it('a patch that applies but leaves the gate failing says so', { timeout: 120_000 }, async () => {
      const { w } = await drafted(patchOf(HUNK('return `${count} ${word}es`;')));
      expect(checks(w)).toMatchObject({ applied: true, passed: false });
      expect(checks(w).gate.exit_code).not.toBe(0);
    });

    it('a patch over max_patch_bytes is refused', async () => {
      const big = patchOf(HUNK('return 1;')) + '#'.repeat(30_000);
      const { w } = await drafted(big);
      expect(checks(w)).toMatchObject({ applied: false, passed: false });
      expect(JSON.stringify(checks(w).problems)).toMatch(/large/);
    });
  });
}

// Kills a child and everything it started (the Python twin runs under a
// small Node launcher), and waits for it to be gone.
function stop(child: ReturnType<typeof spawn>): Promise<void> {
  return new Promise((resolve) => {
    if (child.exitCode !== null || child.pid === undefined) return resolve();
    child.once('exit', () => resolve());
    if (process.platform === 'win32') {
      execFile('taskkill', ['/pid', String(child.pid), '/T', '/F'], () => resolve());
    } else {
      child.kill('SIGKILL');
    }
    setTimeout(resolve, 5000);
  });
}
