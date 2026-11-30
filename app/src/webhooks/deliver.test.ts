import { describe, expect, it } from 'vitest';
import { listDeliveries } from '../repo/webhooks.ts';
import { memoryDb } from '../testing.ts';
import { RETRY_MINUTES, afterFailure, deliverDue } from './deliver.ts';
import type { FetchLike } from './deliver.ts';
import { createWebhook, emit } from './hooks.ts';
import { verifySignature } from './sign.ts';

const T0 = Date.parse('2026-12-01T09:00:00.000Z');
const HOSTS = ['127.0.0.1', 'localhost'];

function setup() {
  const db = memoryDb();
  const hook = createWebhook(
    db,
    { url: 'http://127.0.0.1:9/in', events: ['issue.created'] },
    HOSTS,
    new Date(T0).toISOString(),
  );
  emit(db, 'issue.created', { issue: { id: 1 } }, new Date(T0).toISOString());
  return { db, hook };
}

function recorder(status: number | Error) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetch: FetchLike = async (url, init) => {
    calls.push({ url, init });
    if (status instanceof Error) throw status;
    return new Response(null, { status });
  };
  return { calls, fetch };
}

const minutes = (n: number) => new Date(T0 + n * 60_000);

describe('webhook delivery', () => {
  it('sends a signed POST and marks it delivered', async () => {
    const { db, hook } = setup();
    const { calls, fetch } = recorder(204);
    const s = await deliverDue(db, {
      now: () => minutes(0),
      fetch,
      allowedHosts: HOSTS,
    });
    expect(s).toEqual({ attempted: 1, delivered: 1, failed: 0, dead: 0 });
    const headers = new Headers(calls[0]?.init.headers);
    const body = String(calls[0]?.init.body);
    const ok = verifySignature(
      hook.secret,
      headers.get('x-shoal-signature') ?? '',
      body,
      {
        now: T0 / 1000,
      },
    );
    expect(ok).toBe(true);
    expect(listDeliveries(db, 'delivered')).toHaveLength(1);
  });

  it('retries after 1, 5, 30 and 120 minutes, then dead', async () => {
    const { db } = setup();
    const { calls, fetch } = recorder(500);
    let at = 0;
    for (const wait of [...RETRY_MINUTES, null]) {
      await deliverDue(db, { now: () => minutes(at), fetch, allowedHosts: HOSTS });
      const [row] = listDeliveries(db, null);
      if (wait === null) {
        expect(row).toMatchObject({ status: 'dead', next_attempt_at: null });
      } else {
        at += wait;
        expect(row?.next_attempt_at).toBe(minutes(at).toISOString());
      }
    }
    expect(calls).toHaveLength(5);
    expect(
      new Set(calls.map((c) => new Headers(c.init.headers).get('x-shoal-delivery')))
        .size,
    ).toBe(1);
    expect(afterFailure(5, minutes(0))).toBeNull();
  });

  it('sends nothing to a host that is no longer allowed', async () => {
    const { db } = setup();
    const { calls, fetch } = recorder(200);
    const s = await deliverDue(db, {
      now: () => minutes(0),
      fetch,
      allowedHosts: ['localhost'],
    });
    expect(calls).toHaveLength(0);
    expect(s.dead).toBe(1);
    expect(listDeliveries(db, 'dead')[0]?.last_error).toBe(
      'host not allowed: 127.0.0.1',
    );
  });

  it('counts a network error as a failed attempt', async () => {
    const { db } = setup();
    const { fetch } = recorder(new Error('ECONNREFUSED'));
    await deliverDue(db, { now: () => minutes(0), fetch, allowedHosts: HOSTS });
    expect(listDeliveries(db, 'failed')[0]).toMatchObject({
      attempts: 1,
      last_error: 'ECONNREFUSED',
    });
  });
});
