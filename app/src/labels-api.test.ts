import { describe, expect, it } from 'vitest';
import { addIssue, sendJson, testApp } from './testing.ts';
import type { TestApp } from './testing.ts';

interface Reply {
  status: number;
  body: { labels?: unknown; error?: { code: string; message: string } };
}

async function call(
  t: TestApp,
  method: string,
  path: string,
  body?: unknown,
): Promise<Reply> {
  const res = await sendJson(t.app, method, path, body);
  const text = await res.text();
  const parsed = (text ? JSON.parse(text) : {}) as Reply['body'];
  return { status: res.status, body: parsed };
}

function attach(t: TestApp, id: number, name: string): Promise<Reply> {
  return call(t, 'POST', `/api/issues/${id}/labels`, { name });
}

describe('POST /api/issues/:id/labels', () => {
  it('attaches a normalised name with 201, then answers 200', async () => {
    const t = testApp();
    const id = addIssue(t.db);
    expect(await attach(t, id, ' Docs ')).toEqual({
      status: 201,
      body: { labels: ['docs'] },
    });
    expect(await attach(t, id, 'docs')).toEqual({
      status: 200,
      body: { labels: ['docs'] },
    });
  });

  it('refuses an invalid name with the name as sent', async () => {
    const t = testApp();
    const id = addIssue(t.db);
    const res = await attach(t, id, 'Bad Name');
    expect(res.status).toBe(400);
    expect(res.body.error).toEqual({
      code: 'invalid_label',
      message: 'invalid label: Bad Name',
    });
  });

  it('refuses a body that is not an object, and a missing name', async () => {
    const t = testApp();
    const id = addIssue(t.db);
    const path = `/api/issues/${id}/labels`;
    const bad = await call(t, 'POST', path, '[1]');
    expect(bad.body.error?.message).toBe('request body must be a JSON object');
    const none = await call(t, 'POST', path, {});
    expect(none.body.error).toEqual({
      code: 'invalid_request',
      message: 'name is required',
    });
  });

  it('refuses the eleventh label', async () => {
    const t = testApp();
    const id = addIssue(t.db);
    for (let i = 1; i <= 10; i += 1) await attach(t, id, `label-${i}`);
    const res = await attach(t, id, 'label-11');
    expect(res.status).toBe(400);
    expect(res.body.error).toEqual({
      code: 'too_many_labels',
      message: `issue ${id} already has 10 labels`,
    });
  });

  it('answers 404 for an issue that does not exist', async () => {
    const t = testApp();
    const res = await attach(t, 7, 'docs');
    expect(res.status).toBe(404);
    expect(res.body.error?.message).toBe('issue 7 not found');
  });

  it('sets updated_at on the issue', async () => {
    const t = testApp();
    const id = addIssue(t.db, { updated_at: '2026-11-01T08:00:00.000Z' });
    await attach(t, id, 'docs');
    const row = t.db.prepare('SELECT updated_at FROM issues WHERE id = ?').get(id);
    expect(row).toEqual({ updated_at: '2026-11-29T09:00:00.000Z' });
  });
});

describe('DELETE /api/issues/:id/labels/:name', () => {
  it('removes a label and normalises the name in the path', async () => {
    const t = testApp();
    const id = addIssue(t.db);
    await attach(t, id, 'docs');
    await attach(t, id, 'api');
    const res = await call(t, 'DELETE', `/api/issues/${id}/labels/DOCS`);
    expect(res).toEqual({ status: 200, body: { labels: ['api'] } });
  });

  it('answers 404 when the issue does not have the label', async () => {
    const t = testApp();
    const id = addIssue(t.db);
    const res = await call(t, 'DELETE', `/api/issues/${id}/labels/docs`);
    expect(res.status).toBe(404);
    expect(res.body.error?.message).toBe(`issue ${id} has no label docs`);
  });
});

describe('labels on issues', () => {
  it('lists every label with its issue count, zero included', async () => {
    const t = testApp();
    const id = addIssue(t.db);
    await attach(t, id, 'docs');
    await attach(t, id, 'api');
    await call(t, 'DELETE', `/api/issues/${id}/labels/api`);
    const res = await call(t, 'GET', '/api/labels');
    expect(res.body).toEqual({
      labels: [
        { name: 'api', issue_count: 0 },
        { name: 'docs', issue_count: 1 },
      ],
      count: 2,
    });
  });

  it('adds labels to the list, detail and create responses', async () => {
    const t = testApp();
    const created = await call(t, 'POST', '/api/issues', { title: 'One' });
    expect(created.body).toMatchObject({ labels: [] });
    const id = (created.body as unknown as { id: number }).id;
    await attach(t, id, 'b');
    await attach(t, id, 'a');
    const detail = await call(t, 'GET', `/api/issues/${id}`);
    expect(detail.body).toMatchObject({ labels: ['a', 'b'] });
    const list = await call(t, 'GET', '/api/issues');
    expect(list.body).toMatchObject({ issues: [{ labels: ['a', 'b'] }] });
  });

  it('filters the list by label, together with status', async () => {
    const t = testApp();
    const open = addIssue(t.db, { title: 'open' });
    const done = addIssue(t.db, { title: 'done', status: 'closed' });
    addIssue(t.db, { title: 'plain' });
    await attach(t, open, 'docs');
    await attach(t, done, 'docs');
    const titles = async (query: string) => {
      const res = await call(t, 'GET', `/api/issues?${query}`);
      const issues = (res.body as unknown as { issues: { title: string }[] })
        .issues;
      return issues.map((i) => i.title).sort();
    };
    expect(await titles('label=DOCS')).toEqual(['open']);
    expect(await titles('label=docs&status=all')).toEqual(['done', 'open']);
    expect(await titles('label=other')).toEqual([]);
    const bad = await call(t, 'GET', '/api/issues?label=no%20way');
    expect(bad.status).toBe(400);
  });

  it('drops the links when an issue is deleted', async () => {
    const t = testApp();
    const id = addIssue(t.db);
    await attach(t, id, 'docs');
    await call(t, 'DELETE', `/api/issues/${id}`);
    const left = t.db.prepare('SELECT COUNT(*) AS n FROM issue_labels').get();
    expect(left).toEqual({ n: 0 });
  });
});
