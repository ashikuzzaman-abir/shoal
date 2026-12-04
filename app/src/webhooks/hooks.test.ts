import { describe, expect, it } from 'vitest';
import { run } from '../cli/main.ts';
import { listDeliveries } from '../repo/webhooks.ts';
import { NOW, sendJson, testApp } from '../testing.ts';
import {
  WebhookError,
  createWebhook,
  maskSecret,
  parseAllowedHosts,
} from './hooks.ts';

const HOOK = 'http://127.0.0.1:9/in';

describe('webhook tables', () => {
  it('migration 0008 creates webhooks and webhook_deliveries', () => {
    const { db } = testApp();
    const names = db
      .prepare(
        'SELECT name FROM sqlite_master ' +
          "WHERE type = 'table' AND name LIKE 'webhook%'",
      )
      .all()
      .map((r) => (r as { name: string }).name)
      .sort();
    expect(names).toEqual(['webhook_deliveries', 'webhooks']);
  });
});

describe('webhook outbox', () => {
  it('writes a delivery with the change, and rolls both back together', async () => {
    const { db, app } = testApp();
    await sendJson(app, 'POST', '/api/webhooks', {
      url: HOOK,
      events: ['issue.created'],
    });
    await sendJson(app, 'POST', '/api/issues', { title: 'Saved' });
    expect(listDeliveries(db, 'pending')).toHaveLength(1);
    db.exec(
      'CREATE TRIGGER stop BEFORE INSERT ON webhook_deliveries ' +
        "BEGIN SELECT RAISE(ABORT, 'no'); END",
    );
    const res = await sendJson(app, 'POST', '/api/issues', { title: 'Lost' });
    expect(res.status).toBe(500);
    expect(db.prepare('SELECT COUNT(*) AS n FROM issues').get()).toEqual({ n: 1 });
  });
});

describe('webhook rules', () => {
  it('allows only listed hosts, loopback by default', () => {
    expect(parseAllowedHosts(undefined)).toEqual(['127.0.0.1', 'localhost']);
    const { db } = testApp();
    const make = (url: string) =>
      createWebhook(
        db,
        { url, events: ['issue.created'] },
        ['localhost'],
        NOW.toISOString(),
      );
    expect(() => make('http://example.com/x')).toThrow(WebhookError);
    expect(make('http://localhost:8/x').url).toBe('http://localhost:8/x');
  });

  it('shows a new secret once and masks it after', async () => {
    const { app } = testApp();
    const made = await sendJson(app, 'POST', '/api/webhooks', {
      url: HOOK,
      events: ['issue.closed'],
    });
    const { secret } = (await made.json()) as { secret: string };
    expect(secret).toMatch(/^whsec_[0-9a-f]{64}$/);
    const listed = await (await sendJson(app, 'GET', '/api/webhooks')).text();
    expect(listed).not.toContain(secret);
    expect(listed).toContain(maskSecret(secret));
  });
});

describe('webhook API', () => {
  it('creates, lists and deletes webhooks, refusing bad input', async () => {
    const { app } = testApp();
    const bad = await sendJson(app, 'POST', '/api/webhooks', {
      url: HOOK,
      events: ['x'],
    });
    expect(bad.status).toBe(400);
    const made = await sendJson(app, 'POST', '/api/webhooks', {
      url: HOOK,
      events: ['comment.created'],
    });
    expect(made.status).toBe(201);
    const list = (await (await sendJson(app, 'GET', '/api/webhooks')).json()) as {
      count: number;
    };
    expect(list.count).toBe(1);
    expect((await sendJson(app, 'DELETE', '/api/webhooks/1')).status).toBe(204);
    expect((await sendJson(app, 'DELETE', '/api/webhooks/1')).status).toBe(404);
  });
});

describe('shoal webhooks', () => {
  it('adds, lists, delivers once and lists deliveries', async () => {
    const { db } = testApp();
    let out = '';
    const io = {
      db,
      env: {},
      now: () => NOW,
      stdout: (s: string) => void (out += s),
      stderr: () => undefined,
      fetch: async () => new Response(null, { status: 204 }),
    };
    expect(
      await run(['webhooks', 'add', HOOK, '--events', 'issue.created'], io),
    ).toBe(0);
    expect(out).toMatch(/Secret: whsec_[0-9a-f]{64}/);
    expect(await run(['create', 'From the CLI'], io)).toBe(0);
    expect(await run(['webhooks', 'deliver', '--once'], io)).toBe(0);
    expect(out).toContain('Delivered 1, failed 0, dead 0');
    out = '';
    expect(await run(['webhooks', 'deliveries', '--json'], io)).toBe(0);
    expect(JSON.parse(out).deliveries[0]).toMatchObject({ status: 'delivered' });
    expect(await run(['webhooks', 'nope'], io)).toBe(2);
  });
});
