// Acceptance tests for feature B of Chapter 14 (docs/specs/rate-limit.md).
// They use only Shoal's public entry points: createApp, loadConfig and
// openDatabase, and move an injected clock instead of waiting. Run them
// with npm run checkpoint 14.
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../../app/src/app.ts';
import { loadConfig } from '../../app/src/config.ts';
import { openDatabase } from '../../app/src/db.ts';
import type { Database } from '../../app/src/db.ts';

const T0 = Date.parse('2026-12-01T09:00:00.000Z');

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Body = any;

const openDbs: Database[] = [];

afterEach(() => {
  for (const db of openDbs.splice(0)) if (db.open) db.close();
});

interface Reply {
  status: number;
  retryAfter: string | null;
  body: Body;
}

interface World {
  db: Database;
  // Milliseconds after T0.
  at(ms: number): void;
  post(client?: string, body?: unknown): Promise<Reply>;
  call(method: string, path: string, body?: unknown): Promise<Reply>;
  comments(): number;
}

// The options object is built first, so an option the app does not know
// yet is not a type error here; the test fails on behaviour instead.
function world(rateLimit?: string): World {
  const db = openDatabase(':memory:');
  openDbs.push(db);
  db.prepare(
    "INSERT INTO issues (title, created_at, updated_at) VALUES ('Target', ?, ?)",
  ).run('2026-11-01T08:00:00.000Z', '2026-11-01T08:00:00.000Z');
  let clock = T0;
  const options: Record<string, unknown> = { db, now: () => new Date(clock) };
  if (rateLimit !== undefined) options.rateLimit = rateLimit;
  const app = createApp(options as unknown as Parameters<typeof createApp>[0]);
  async function send(
    method: string,
    path: string,
    body: unknown,
    headers: Record<string, string> = {},
  ): Promise<Reply> {
    const init: RequestInit = { method, headers: { ...headers } };
    if (body !== undefined) {
      init.body = typeof body === 'string' ? body : JSON.stringify(body);
      (init.headers as Record<string, string>)['content-type'] = 'application/json';
    }
    const res = await app.request(path, init);
    const text = await res.text();
    let parsed: Body = null;
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }
    return {
      status: res.status,
      retryAfter: res.headers.get('retry-after'),
      body: parsed,
    };
  }
  return {
    db,
    at(ms) {
      clock = T0 + ms;
    },
    post(client, body = { author: 'Ines', body: 'A note.' }) {
      const headers: Record<string, string> =
        client === undefined ? {} : { 'x-shoal-client': client };
      return send('POST', '/api/issues/1/comments', body, headers);
    },
    call(method, path, body) {
      return send(method, path, body);
    },
    comments() {
      return (
        db.prepare('SELECT COUNT(*) AS n FROM comments').get() as { n: number }
      ).n;
    },
  };
}

function refused(seconds: number): Omit<Reply, 'body'> & { body: Body } {
  return {
    status: 429,
    retryAfter: String(seconds),
    body: {
      error: {
        code: 'rate_limited',
        message: `too many comments; retry after ${seconds} seconds`,
      },
    },
  };
}

describe('rate limiting comments', () => {
  it('allows N comments, then answers 429 with Retry-After and stores nothing', async () => {
    const w = world('3/60');
    for (let n = 0; n < 3; n += 1) {
      w.at(n * 1000);
      expect((await w.post('a')).status).toBe(201);
    }
    w.at(20_000);
    expect(await w.post('a')).toEqual(refused(40));
    expect(w.comments()).toBe(3);
  });

  it('rounds Retry-After up to whole seconds, never below 1', async () => {
    const w = world('2/10');
    w.at(0);
    await w.post('a');
    w.at(500);
    await w.post('a');
    w.at(1200);
    expect(await w.post('a')).toEqual(refused(9));
    w.at(9_999);
    expect(await w.post('a')).toEqual(refused(1));
  });

  it('slides: a request exactly S seconds old no longer counts', async () => {
    const w = world('2/60');
    w.at(0);
    await w.post('a');
    w.at(30_000);
    await w.post('a');
    w.at(59_999);
    expect((await w.post('a')).status).toBe(429);
    w.at(60_000);
    expect((await w.post('a')).status).toBe(201);
    w.at(60_001);
    expect(await w.post('a')).toEqual(refused(30));
  });

  it('does not count refused requests', async () => {
    const w = world('1/60');
    w.at(0);
    expect((await w.post('a')).status).toBe(201);
    w.at(30_000);
    expect((await w.post('a')).status).toBe(429);
    w.at(60_000);
    expect((await w.post('a')).status).toBe(201);
  });

  it('counts a request that fails for another reason', async () => {
    const w = world('2/60');
    w.at(0);
    const broken = await w.post('a', 'not json');
    expect(broken.status).not.toBe(429);
    expect(broken.status).not.toBe(201);
    expect((await w.post('a')).status).toBe(201);
    expect((await w.post('a')).status).toBe(429);
  });

  it('counts each client on its own, by trimmed X-Shoal-Client', async () => {
    const w = world('1/60');
    w.at(0);
    expect((await w.post('alpha')).status).toBe(201);
    expect((await w.post('  alpha  ')).status).toBe(429);
    expect((await w.post('beta')).status).toBe(201);
    expect((await w.post()).status).toBe(201);
    expect((await w.post()).status).toBe(429);
    expect((await w.post('   ')).status).toBe(429);
  });

  it('limits only POST on the comments route', async () => {
    const w = world('1/60');
    w.at(0);
    await w.post();
    expect((await w.post()).status).toBe(429);
    for (let n = 0; n < 3; n += 1) {
      expect((await w.call('GET', '/api/issues/1/comments')).status).toBe(200);
      expect((await w.call('POST', '/api/issues', { title: `t${n}` })).status).toBe(
        201,
      );
      expect((await w.call('GET', '/api/issues/1')).status).toBe(200);
    }
  });

  it('has no limit without the option, or with off', async () => {
    const limited = world('1/60');
    limited.at(0);
    await limited.post('a');
    expect((await limited.post('a')).status).toBe(429);
    for (const w of [world(), world('off')]) {
      w.at(0);
      for (let n = 0; n < 40; n += 1) {
        expect((await w.post('a')).status).toBe(201);
      }
      expect(w.comments()).toBe(40);
    }
  });

  it('refuses a bad setting in createApp', () => {
    const db = openDatabase(':memory:');
    openDbs.push(db);
    const options = { db, rateLimit: '10' };
    expect(() => createApp(options)).toThrow('invalid SHOAL_RATE_LIMIT: 10');
  });
});

describe('rate limiting setting', () => {
  it('defaults to 10/60 and keeps a valid value as written', () => {
    const config = loadConfig({}) as unknown as Record<string, unknown>;
    expect(config.rateLimit).toBe('10/60');
    expect((loadConfig({ SHOAL_RATE_LIMIT: '' }) as Body).rateLimit).toBe('10/60');
    expect((loadConfig({ SHOAL_RATE_LIMIT: '5/10' }) as Body).rateLimit).toBe(
      '5/10',
    );
    expect((loadConfig({ SHOAL_RATE_LIMIT: 'off' }) as Body).rateLimit).toBe('off');
    expect((loadConfig({ SHOAL_RATE_LIMIT: '10000/86400' }) as Body).rateLimit).toBe(
      '10000/86400',
    );
  });

  it('refuses a value that is not N/seconds within the limits', () => {
    for (const bad of [
      '10',
      '0/60',
      '10/0',
      'ten/60',
      '10/60/1',
      '10001/60',
      '1/86401',
    ]) {
      expect(() => loadConfig({ SHOAL_RATE_LIMIT: bad }), bad).toThrow(
        `invalid SHOAL_RATE_LIMIT: ${bad} (use N/seconds, for example 10/60, or off)`,
      );
    }
  });
});
