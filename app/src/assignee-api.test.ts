import { describe, expect, it } from 'vitest';
import { ASSIGNEE_REQUIRED } from './assignee.ts';
import { NOW, addIssue, sendJson, testApp } from './testing.ts';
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

const coded = (status: number, code: string, message: string): Reply => ({
  status,
  body: { error: { code, message } },
});

// The created_at and updated_at that addIssue gives an issue.
const EARLIER = '2026-11-01T08:00:00.000Z';

describe('PUT /api/issues/:id/assignee', () => {
  it('stores the normalised name, returns the issue and marks it updated', async () => {
    const t = testApp();
    const id = addIssue(t.db, { title: 'Owned' });
    const res = await call(t, 'PUT', `/api/issues/${id}/assignee`, {
      assignee: ' Ines ',
    });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      id,
      title: 'Owned',
      assignee: 'ines',
      labels: [],
      updated_at: NOW.toISOString(),
    });
  });

  it('leaves updated_at alone when the name does not change', async () => {
    const t = testApp();
    const id = addIssue(t.db);
    await call(t, 'PUT', `/api/issues/${id}/assignee`, { assignee: 'ines' });
    t.db.prepare('UPDATE issues SET updated_at = ? WHERE id = ?').run(EARLIER, id);
    const res = await call(t, 'PUT', `/api/issues/${id}/assignee`, {
      assignee: 'INES',
    });
    expect(res.body).toMatchObject({ assignee: 'ines', updated_at: EARLIER });
  });

  it('checks the issue, then the body, then the name', async () => {
    const t = testApp();
    const id = addIssue(t.db);
    const path = `/api/issues/${id}/assignee`;
    expect(await call(t, 'PUT', '/api/issues/9/assignee', 'nope')).toEqual(
      coded(404, 'not_found', 'issue 9 not found'),
    );
    expect(await call(t, 'PUT', path, '[]')).toEqual(
      coded(400, 'invalid_request', 'request body must be a JSON object'),
    );
    for (const body of [
      {},
      { assignee: ' ' },
      { assignee: 3 },
      { assignee: null },
    ]) {
      expect(await call(t, 'PUT', path, body)).toEqual(
        coded(400, 'invalid_request', ASSIGNEE_REQUIRED),
      );
    }
    expect(await call(t, 'PUT', path, { assignee: 'Ines Ortiz' })).toEqual(
      coded(400, 'invalid_assignee', 'invalid assignee: Ines Ortiz'),
    );
    expect((await call(t, 'GET', `/api/issues/${id}`)).body.assignee).toBeNull();
  });
});

describe('DELETE /api/issues/:id/assignee', () => {
  it('clears the name, and changes nothing on an issue with nobody', async () => {
    const t = testApp();
    const id = addIssue(t.db);
    await call(t, 'PUT', `/api/issues/${id}/assignee`, { assignee: 'ines' });
    t.db.prepare('UPDATE issues SET updated_at = ? WHERE id = ?').run(EARLIER, id);
    const cleared = await call(t, 'DELETE', `/api/issues/${id}/assignee`);
    expect(cleared.status).toBe(200);
    expect(cleared.body).toMatchObject({
      assignee: null,
      updated_at: NOW.toISOString(),
    });
    const other = addIssue(t.db);
    const again = await call(t, 'DELETE', `/api/issues/${other}/assignee`);
    expect(again.body).toMatchObject({ assignee: null, updated_at: EARLIER });
    expect(await call(t, 'DELETE', '/api/issues/99/assignee')).toEqual(
      coded(404, 'not_found', 'issue 99 not found'),
    );
  });
});

describe('GET /api/issues?assignee=', () => {
  it('filters by one normalised name, with the other filters', async () => {
    const t = testApp();
    const a = addIssue(t.db, { title: 'Parser crash', priority: 'high' });
    const b = addIssue(t.db, { title: 'Parser docs', status: 'closed' });
    const c = addIssue(t.db, { title: 'Theme' });
    for (const id of [a, b]) {
      await call(t, 'PUT', `/api/issues/${id}/assignee`, { assignee: 'ines' });
    }
    await call(t, 'PUT', `/api/issues/${c}/assignee`, { assignee: 'omar' });
    expect(await ids(t, 'assignee=Ines')).toEqual([a]);
    expect(await ids(t, 'assignee=ines&status=all')).toEqual([a, b]);
    expect(await ids(t, 'assignee=ines&priority=high')).toEqual([a]);
    expect(await ids(t, 'assignee=ines&q=parser&status=all')).toEqual([a, b]);
    expect(await ids(t, 'assignee=omar&q=parser')).toEqual([]);
  });

  it('refuses a bad or empty name in the coded shape', async () => {
    const t = testApp();
    expect(await call(t, 'GET', '/api/issues?assignee=a%20b')).toEqual(
      coded(400, 'invalid_assignee', 'invalid assignee: a b'),
    );
    expect(await call(t, 'GET', '/api/issues?assignee=')).toEqual(
      coded(400, 'invalid_assignee', 'invalid assignee: '),
    );
  });
});
