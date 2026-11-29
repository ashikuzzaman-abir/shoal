import { describe, expect, it } from 'vitest';
import { BAD_PRIORITY } from './priority.ts';
import { addIssue, sendJson, testApp } from './testing.ts';
import type { TestApp } from './testing.ts';

interface Reply {
  status: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  body: any;
}

async function call(
  t: TestApp,
  method: string,
  path: string,
  body?: unknown,
): Promise<Reply> {
  const res = await sendJson(t.app, method, path, body);
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : {} };
}

async function ids(t: TestApp, query: string): Promise<number[]> {
  const res = await call(t, 'GET', `/api/issues?${query}`);
  expect(res.status).toBe(200);
  return (res.body.issues as { id: number }[]).map((i) => i.id).sort();
}

describe('priority on create and patch', () => {
  it('defaults to normal and keeps a given priority', async () => {
    const t = testApp();
    const plain = await call(t, 'POST', '/api/issues', { title: 'Plain' });
    expect(plain.body.priority).toBe('normal');
    const high = await call(t, 'POST', '/api/issues', {
      title: 'High',
      priority: 'high',
    });
    expect(high).toMatchObject({ status: 201, body: { priority: 'high' } });
  });

  it('refuses a bad priority with the plain error string', async () => {
    const t = testApp();
    const res = await call(t, 'POST', '/api/issues', {
      title: 'Bad',
      priority: 'High',
    });
    expect(res).toEqual({ status: 400, body: { error: BAD_PRIORITY } });
    expect(await ids(t, 'status=all')).toEqual([]);
  });

  it('changes only the priority in a patch', async () => {
    const t = testApp();
    const id = addIssue(t.db, { title: 'Kept', priority: 'low' });
    const res = await call(t, 'PATCH', `/api/issues/${id}`, {
      priority: 'urgent',
    });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ title: 'Kept', priority: 'urgent' });
    const bad = await call(t, 'PATCH', `/api/issues/${id}`, { priority: 'x' });
    expect(bad).toEqual({ status: 400, body: { error: BAD_PRIORITY } });
  });
});

describe('GET /api/issues?priority=', () => {
  it('filters by one priority, with the status and label filters', async () => {
    const t = testApp();
    const high = addIssue(t.db, { priority: 'high' });
    const closed = addIssue(t.db, { priority: 'high', status: 'closed' });
    const low = addIssue(t.db, { priority: 'low' });
    await call(t, 'POST', `/api/issues/${low}/labels`, { name: 'docs' });
    expect(await ids(t, 'priority=high')).toEqual([high]);
    expect(await ids(t, 'priority=high&status=all')).toEqual([high, closed]);
    expect(await ids(t, 'priority=low&label=docs')).toEqual([low]);
    expect(await ids(t, 'priority=high&label=docs')).toEqual([]);
  });

  it('refuses a value that is not a priority, even an empty one', async () => {
    const t = testApp();
    for (const value of ['High', '', 'none']) {
      const res = await call(t, 'GET', `/api/issues?priority=${value}`);
      expect(res).toEqual({
        status: 400,
        body: { error: { code: 'invalid_priority', message: BAD_PRIORITY } },
      });
    }
  });
});
