import { describe, expect, it } from 'vitest';
import { createApp } from './app.ts';
import { loadConfig } from './config.ts';
import { RateLimitError, SlidingWindow, parseRateLimit } from './rate-limit.ts';
import { addIssue, memoryDb } from './testing.ts';

describe('parseRateLimit', () => {
  it('reads N/S and off', () => {
    expect(parseRateLimit('10/60')).toEqual({ max: 10, windowMs: 60_000 });
    expect(parseRateLimit('1/1')).toEqual({ max: 1, windowMs: 1000 });
    expect(parseRateLimit('off')).toBeNull();
  });

  it('refuses everything else with the message the server shows', () => {
    for (const bad of ['', '10', '0/60', '10/0', '1/86401', 'OFF', ' 10/60']) {
      expect(() => parseRateLimit(bad), bad).toThrow(RateLimitError);
    }
    expect(() => parseRateLimit('x')).toThrow(
      'invalid SHOAL_RATE_LIMIT: x (use N/seconds, for example 10/60, or off)',
    );
  });

  it('is part of the server config with 10/60 as the default', () => {
    expect(loadConfig({}).rateLimit).toBe('10/60');
    expect(loadConfig({ SHOAL_RATE_LIMIT: 'off' }).rateLimit).toBe('off');
    expect(() => loadConfig({ SHOAL_RATE_LIMIT: 'lots' })).toThrow(RateLimitError);
  });
});

describe('SlidingWindow', () => {
  it('counts each client on its own and slides', () => {
    const w = new SlidingWindow({ max: 2, windowMs: 10_000 });
    expect(w.check('a', 0)).toEqual({ ok: true });
    expect(w.check('a', 4_000)).toEqual({ ok: true });
    expect(w.check('b', 4_000)).toEqual({ ok: true });
    expect(w.check('a', 5_000)).toEqual({ ok: false, retryAfter: 5 });
    expect(w.check('a', 10_000)).toEqual({ ok: true });
    expect(w.check('a', 13_999)).toEqual({ ok: false, retryAfter: 1 });
  });

  it('forgets clients with nothing in the window', () => {
    const w = new SlidingWindow({ max: 5, windowMs: 1_000 });
    for (let n = 0; n < 999; n += 1) w.check(`c${n}`, 0);
    expect(w.size).toBe(999);
    w.check('late', 5_000);
    expect(w.size).toBe(1);
  });
});

describe('the comment route with a limit', () => {
  it('answers 429 with Retry-After once the limit is reached', async () => {
    const db = memoryDb();
    const id = addIssue(db);
    let clock = Date.parse('2026-12-01T09:00:00Z');
    const app = createApp({ db, now: () => new Date(clock), rateLimit: '1/30' });
    const post = () =>
      app.request(`/api/issues/${id}/comments`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-shoal-client': 'me' },
        body: JSON.stringify({ author: 'Ines', body: 'hi' }),
      });
    expect((await post()).status).toBe(201);
    clock += 10_000;
    const refused = await post();
    expect(refused.status).toBe(429);
    expect(refused.headers.get('retry-after')).toBe('20');
    expect(await refused.json()).toEqual({
      error: {
        code: 'rate_limited',
        message: 'too many comments; retry after 20 seconds',
      },
    });
    clock += 20_000;
    expect((await post()).status).toBe(201);
    db.close();
  });

  it('refuses a bad setting when the app is created', () => {
    const db = memoryDb();
    expect(() => createApp({ db, rateLimit: '5' })).toThrow(RateLimitError);
    db.close();
  });
});
