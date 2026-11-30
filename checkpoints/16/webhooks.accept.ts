// Acceptance tests for SH-013, signed outbound webhooks
// (docs/specs/webhooks.md). They use Shoal's public entry points:
// createApp, run (the CLI), openDatabase, and the two functions the spec
// names in app/src/webhooks/sign.ts. No socket is opened: the CLI's
// dispatcher gets a fake fetch and a fixed clock. Run them with
// npm run checkpoint 16.
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../../app/src/app.ts';
import { run } from '../../app/src/cli/main.ts';
import { openDatabase } from '../../app/src/db.ts';
import type { Database } from '../../app/src/db.ts';
import { sign, verifySignature } from '../../app/src/webhooks/sign.ts';

const T0 = '2026-12-01T09:00:00.000Z';
const T0_SEC = Math.floor(Date.parse(T0) / 1000);
const HOOK = 'http://127.0.0.1:9/hook';
const SECRET = 'whsec_' + 'ab'.repeat(32);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Body = any;

const openDbs: Database[] = [];

afterEach(() => {
  for (const db of openDbs.splice(0)) if (db.open) db.close();
});

function memoryDb(): Database {
  const db = openDatabase(':memory:');
  openDbs.push(db);
  return db;
}

function at(start: string, minutes: number, seconds = 0): Date {
  return new Date(Date.parse(start) + minutes * 60_000 + seconds * 1000);
}

interface Reply {
  status: number;
  body: Body;
  text: string;
}

// The options object is built first, so an option the app does not know
// yet is not a type error here; the test fails on behaviour instead.
function api(db: Database, when: string = T0, hosts?: string) {
  const options: Record<string, unknown> = { db, now: () => new Date(when) };
  if (hosts !== undefined) options.webhookHosts = hosts;
  const app = createApp(options as unknown as Parameters<typeof createApp>[0]);
  return async (method: string, path: string, body?: unknown): Promise<Reply> => {
    const init: RequestInit = { method };
    if (body !== undefined) {
      init.body = JSON.stringify(body);
      init.headers = { 'content-type': 'application/json' };
    }
    const res = await app.request(path, init);
    const text = await res.text();
    let parsed: Body = null;
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }
    return { status: res.status, body: parsed, text };
  };
}

interface Call {
  url: string;
  method: string;
  headers: Headers;
  body: string;
}

// A fetch that records every call and answers from `reply`.
function fakeFetch(reply: (n: number) => number | Error = () => 200) {
  const calls: Call[] = [];
  const fetch = async (input: unknown, init: RequestInit = {}) => {
    const url = typeof input === 'string' ? input : String(input);
    calls.push({
      url,
      method: init.method ?? 'GET',
      headers: new Headers(init.headers),
      body: typeof init.body === 'string' ? init.body : String(init.body),
    });
    const answer = reply(calls.length);
    if (answer instanceof Error) throw answer;
    return new Response('ok', { status: answer });
  };
  return { calls, fetch };
}

interface CliResult {
  code: number;
  out: string;
  err: string;
}

async function shoal(
  argv: string[],
  db: Database,
  {
    now = T0 as string | Date,
    env = {} as Record<string, string>,
    fetch = undefined as unknown,
  } = {},
): Promise<CliResult> {
  let out = '';
  let err = '';
  const when = typeof now === 'string' ? new Date(now) : now;
  const io: Record<string, unknown> = {
    db,
    env: { SHOAL_QUIET: '1', ...env },
    now: () => when,
    stdout: (s: string) => void (out += s),
    stderr: (s: string) => void (err += s),
  };
  if (fetch !== undefined) io.fetch = fetch;
  const code = await run(argv, io as unknown as Parameters<typeof run>[1]);
  return { code, out, err };
}

async function deliveries(db: Database): Promise<Body[]> {
  const r = await shoal(['webhooks', 'deliveries', '--json'], db);
  expect(r.code, `shoal webhooks deliveries --json: ${r.err}`).toBe(0);
  return JSON.parse(r.out).deliveries;
}

async function addHook(db: Database, events: string[], url = HOOK) {
  const r = await api(db)('POST', '/api/webhooks', { url, events });
  expect(r.status, `POST /api/webhooks: ${r.text}`).toBe(201);
  return r.body as { id: number; secret: string };
}

async function addIssue(db: Database, title = 'Disk full'): Promise<number> {
  const r = await api(db)('POST', '/api/issues', { title });
  expect(r.status, `POST /api/issues: ${r.text}`).toBe(201);
  return r.body.id;
}

function v1(header: string): string {
  return /v1=([0-9a-f]+)/.exec(header)?.[1] ?? '';
}

describe('webhook signatures', () => {
  const body = '{"event":"issue.created","data":{"issue":{"id":1}}}';

  it('sign and verify round trip', () => {
    const header = sign(SECRET, body, T0_SEC);
    expect(header).toMatch(new RegExp(`^t=${T0_SEC},v1=[0-9a-f]{64}$`));
    expect(verifySignature(SECRET, header, body, { now: T0_SEC })).toBe(true);
  });

  it('v1 is the HMAC-SHA-256 of t.body', () => {
    const expected = createHmac('sha256', SECRET)
      .update(`${T0_SEC}.${body}`)
      .digest('hex');
    expect(v1(sign(SECRET, body, T0_SEC))).toBe(expected);
  });

  it('a tampered body fails', () => {
    const header = sign(SECRET, body, T0_SEC);
    const tampered = body.replace('"id":1', '"id":2');
    expect(verifySignature(SECRET, header, tampered, { now: T0_SEC })).toBe(false);
  });

  it('a stale timestamp fails, within the tolerance passes', () => {
    const header = sign(SECRET, body, T0_SEC);
    const check = (now: number, toleranceSec?: number) =>
      verifySignature(SECRET, header, body, { now, toleranceSec });
    expect(check(T0_SEC + 300)).toBe(true);
    expect(check(T0_SEC - 300)).toBe(true);
    expect(check(T0_SEC + 301)).toBe(false);
    expect(check(T0_SEC - 301)).toBe(false);
    expect(check(T0_SEC + 11, 10)).toBe(false);
  });

  it('a wrong secret fails', () => {
    const header = sign(SECRET, body, T0_SEC);
    const other = 'whsec_' + 'cd'.repeat(32);
    expect(verifySignature(other, header, body, { now: T0_SEC })).toBe(false);
  });

  it('a malformed header is false, not an exception', () => {
    for (const header of ['', 'garbage', `t=${T0_SEC}`, 't=x,v1=zz', 'v1=00']) {
      expect(verifySignature(SECRET, header, body, { now: T0_SEC })).toBe(false);
    }
  });

  it('the compare is constant-time', () => {
    const file = join('app', 'src', 'webhooks', 'sign.ts');
    expect(readFileSync(file, 'utf8')).toMatch(/timingSafeEqual/);
  });
});

describe('webhook delivery', () => {
  it('creating an issue writes one pending delivery and sends nothing', async () => {
    const db = memoryDb();
    await addHook(db, ['issue.created']);
    await addIssue(db);
    const rows = await deliveries(db);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      event: 'issue.created',
      status: 'pending',
      attempts: 0,
    });
  });

  it('a failed outbox write rolls back the change', async () => {
    const db = memoryDb();
    await addHook(db, ['issue.created']);
    db.exec(
      'CREATE TRIGGER outbox_down BEFORE INSERT ON webhook_deliveries ' +
        "BEGIN SELECT RAISE(ABORT, 'outbox down'); END",
    );
    const r = await api(db)('POST', '/api/issues', { title: 'Lost' });
    expect(r.status).toBe(500);
    const count = db.prepare('SELECT COUNT(*) AS n FROM issues').get() as Body;
    expect(count.n).toBe(0);
  });

  it('deliver sends a signed POST the receiver can verify', async () => {
    const db = memoryDb();
    const hook = await addHook(db, ['issue.created']);
    await addIssue(db);
    const { calls, fetch } = fakeFetch(() => 200);
    const r = await shoal(['webhooks', 'deliver', '--once'], db, { fetch });
    expect(r.code, r.err).toBe(0);
    expect(calls).toHaveLength(1);
    const call = calls[0] as Call;
    expect(call.url).toBe(HOOK);
    expect(call.method).toBe('POST');
    expect(call.headers.get('x-shoal-event')).toBe('issue.created');
    const id = call.headers.get('x-shoal-delivery') ?? '';
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    const header = call.headers.get('x-shoal-signature') ?? '';
    const ok = verifySignature(hook.secret, header, call.body, { now: T0_SEC });
    expect(ok).toBe(true);
    const payload = JSON.parse(call.body);
    expect(payload).toMatchObject({ id, event: 'issue.created' });
    expect(payload.data.issue.title).toBe('Disk full');
    const rows = await deliveries(db);
    expect(rows[0]).toMatchObject({
      status: 'delivered',
      attempts: 1,
      last_status: 200,
    });
  });

  it('retries after 1, 5, 30 and 120 minutes, then dead', async () => {
    const db = memoryDb();
    await addHook(db, ['issue.created']);
    await addIssue(db);
    const { calls, fetch } = fakeFetch(() => 500);
    const deliver = (when: Date) =>
      shoal(['webhooks', 'deliver', '--once'], db, { now: when, fetch });
    const steps: [Date, number, string, string | null][] = [
      [at(T0, 0), 1, 'failed', at(T0, 1).toISOString()],
      [at(T0, 0, 59), 1, 'failed', at(T0, 1).toISOString()],
      [at(T0, 1), 2, 'failed', at(T0, 6).toISOString()],
      [at(T0, 6), 3, 'failed', at(T0, 36).toISOString()],
      [at(T0, 36), 4, 'failed', at(T0, 156).toISOString()],
      [at(T0, 155), 4, 'failed', at(T0, 156).toISOString()],
      [at(T0, 156), 5, 'dead', null],
      [at(T0, 600), 5, 'dead', null],
    ];
    for (const [when, attempts, status, next] of steps) {
      const r = await deliver(when);
      expect(r.code, r.err).toBe(0);
      const row = (await deliveries(db))[0];
      expect(row, `at ${when.toISOString()}`).toMatchObject({
        attempts,
        status,
        next_attempt_at: next,
        last_status: 500,
      });
    }
    expect(calls).toHaveLength(5);
  });

  it('one delivery id across retries, a fresh signature each time', async () => {
    const db = memoryDb();
    await addHook(db, ['issue.created']);
    await addIssue(db);
    const { calls, fetch } = fakeFetch((n) => (n < 3 ? 503 : 202));
    for (const when of [at(T0, 0), at(T0, 1), at(T0, 6)]) {
      await shoal(['webhooks', 'deliver', '--once'], db, { now: when, fetch });
    }
    expect(calls).toHaveLength(3);
    const ids = new Set(calls.map((c) => c.headers.get('x-shoal-delivery')));
    expect(ids.size).toBe(1);
    const stamps = calls.map((c) => c.headers.get('x-shoal-signature'));
    expect(new Set(stamps).size).toBe(3);
    expect(new Set(calls.map((c) => c.body)).size).toBe(1);
    expect((await deliveries(db))[0]).toMatchObject({ status: 'delivered' });
  });

  it('a network error counts as a failed attempt', async () => {
    const db = memoryDb();
    await addHook(db, ['issue.created']);
    await addIssue(db);
    const { fetch } = fakeFetch(() => new Error('connect ECONNREFUSED'));
    const r = await shoal(['webhooks', 'deliver', '--once'], db, { fetch });
    expect(r.code, r.err).toBe(0);
    const row = (await deliveries(db))[0];
    expect(row).toMatchObject({ status: 'failed', attempts: 1 });
    expect(String(row.last_error)).not.toBe('');
  });

  it('a host outside the list is refused at creation', async () => {
    const db = memoryDb();
    const r = await api(db)('POST', '/api/webhooks', {
      url: 'http://example.com/hook',
      events: ['issue.created'],
    });
    expect(r.status).toBe(400);
    expect(r.body?.error?.code).toBe('host_not_allowed');
    const wider = await api(db, T0, 'hooks.example,127.0.0.1')('POST', '/api/webhooks', {
      url: 'https://hooks.example/in',
      events: ['issue.created'],
    });
    expect(wider.status, wider.text).toBe(201);
  });

  it('a host no longer allowed is not sent to, and the delivery dies', async () => {
    const db = memoryDb();
    await addHook(db, ['issue.created']);
    await addIssue(db);
    const { calls, fetch } = fakeFetch(() => 200);
    const env = { SHOAL_WEBHOOK_ALLOWED_HOSTS: 'localhost' };
    const r = await shoal(['webhooks', 'deliver', '--once'], db, { env, fetch });
    expect(r.code, r.err).toBe(0);
    expect(calls).toHaveLength(0);
    const row = (await deliveries(db))[0];
    expect(row).toMatchObject({ status: 'dead' });
    expect(String(row.last_error)).toContain('127.0.0.1');
  });
});

describe('webhook API and CLI', () => {
  it('the secret is shown once, then masked', async () => {
    const db = memoryDb();
    const hook = await addHook(db, ['issue.created']);
    expect(hook.secret).toMatch(/^whsec_[0-9a-f]{64}$/);
    const list = await api(db)('GET', '/api/webhooks');
    expect(list.status).toBe(200);
    expect(list.body.count).toBe(1);
    expect(list.body.webhooks[0].secret).toBe(`whsec_****${hook.secret.slice(-4)}`);
    expect(list.text).not.toContain(hook.secret);
  });

  it('the CLI shows the secret on add only', async () => {
    const db = memoryDb();
    const add = await shoal(
      ['webhooks', 'add', 'http://localhost:9/in', '--events', 'issue.created'],
      db,
    );
    expect(add.code, add.err).toBe(0);
    const secret = /whsec_[0-9a-f]{64}/.exec(add.out)?.[0] ?? '';
    expect(secret).not.toBe('');
    const list = await shoal(['webhooks', 'list'], db);
    expect(list.code, list.err).toBe(0);
    expect(list.out).not.toContain(secret);
    expect(list.out).toContain(`whsec_****${secret.slice(-4)}`);
  });

  it('bad URLs and events are refused', async () => {
    const db = memoryDb();
    const post = api(db);
    for (const body of [
      { url: HOOK, events: [] },
      { url: HOOK, events: ['issue.deleted'] },
      { url: HOOK, events: ['issue.created', 'issue.created'] },
      { url: 'ftp://127.0.0.1/x', events: ['issue.created'] },
      { url: 'not a url', events: ['issue.created'] },
    ]) {
      const r = await post('POST', '/api/webhooks', body);
      expect(r.status, JSON.stringify(body)).toBe(400);
      expect(r.body?.error?.code).toBe('invalid_webhook');
    }
  });

  it('only subscribed events are queued', async () => {
    const db = memoryDb();
    await addHook(db, ['issue.closed']);
    const id = await addIssue(db);
    expect(await deliveries(db)).toHaveLength(0);
    const r = await api(db)('POST', `/api/issues/${id}/close`);
    expect(r.status).toBe(200);
    const rows = await deliveries(db);
    expect(rows.map((d: Body) => d.event)).toEqual(['issue.closed']);
  });

  it('a change sends updated, a close sends closed, a reopen sends updated', async () => {
    const db = memoryDb();
    await addHook(db, ['issue.updated', 'issue.closed']);
    const id = await addIssue(db);
    const send = api(db);
    await send('PATCH', `/api/issues/${id}`, { title: 'Disk nearly full' });
    await send('PATCH', `/api/issues/${id}`, { status: 'closed' });
    await send('POST', `/api/issues/${id}/reopen`);
    const events = (await deliveries(db)).map((d: Body) => d.event);
    expect(events).toEqual(['issue.updated', 'issue.closed', 'issue.updated']);
  });

  it('comments and CLI changes queue their events too', async () => {
    const db = memoryDb();
    await addHook(db, ['issue.created', 'issue.closed', 'comment.created']);
    const made = await shoal(['create', 'From the CLI'], db);
    expect(made.code, made.err).toBe(0);
    await shoal(['comment', '1', 'Looking now', '--author', 'Ines'], db);
    await shoal(['close', '1'], db);
    const r = await api(db)('POST', '/api/issues/1/comments', {
      author: 'Tomas',
      body: 'Fixed.',
    });
    expect(r.status).toBe(201);
    const events = (await deliveries(db)).map((d: Body) => d.event);
    expect(events).toEqual([
      'issue.created',
      'comment.created',
      'issue.closed',
      'comment.created',
    ]);
  });

  it('delete removes the webhook and its deliveries', async () => {
    const db = memoryDb();
    const hook = await addHook(db, ['issue.created']);
    await addIssue(db);
    const send = api(db);
    expect((await send('DELETE', `/api/webhooks/${hook.id}`)).status).toBe(204);
    expect((await send('DELETE', `/api/webhooks/${hook.id}`)).status).toBe(404);
    expect((await send('GET', '/api/webhooks')).body.count).toBe(0);
    expect(await deliveries(db)).toHaveLength(0);
  });

  it('the CLI refuses a host outside the list with exit 1', async () => {
    const db = memoryDb();
    const r = await shoal(
      ['webhooks', 'add', 'http://example.com/in', '--events', 'issue.created'],
      db,
    );
    expect(r.code).toBe(1);
    expect(r.err).toMatch(/example\.com/);
  });
});
