import { describe, expect, it } from 'vitest';
import { addComment, addIssue, sendJson, testApp } from './testing.ts';
import type { Comment, Issue } from './types.ts';

async function body<T>(res: Response): Promise<T> {
  return (await res.json()) as T;
}

describe('GET /api/health', () => {
  it('reports the service name and version', async () => {
    const { app } = testApp();
    const res = await sendJson(app, 'GET', '/api/health');
    expect(res.status).toBe(200);
    expect(await body(res)).toEqual({ ok: true, name: 'shoal', version: '0.1.0' });
  });
});

describe('GET /api/issues', () => {
  it('lists open and in_progress by default, newest update first', async () => {
    const { app, db } = testApp();
    addIssue(db, { title: 'old', updated_at: '2026-11-02T08:00:00.000Z' });
    addIssue(db, { title: 'new', updated_at: '2026-11-20T08:00:00.000Z' });
    addIssue(db, {
      title: 'work',
      status: 'in_progress',
      updated_at: '2026-11-10T08:00:00.000Z',
    });
    addIssue(db, { title: 'done', status: 'closed' });
    const res = await sendJson(app, 'GET', '/api/issues');
    const data = await body<{ issues: Issue[]; count: number }>(res);
    expect(data.count).toBe(3);
    expect(data.issues.map((i) => i.title)).toEqual(['new', 'work', 'old']);
  });

  it('filters by status', async () => {
    const { app, db } = testApp();
    addIssue(db, { title: 'a' });
    addIssue(db, { title: 'b', status: 'closed' });
    const res = await sendJson(app, 'GET', '/api/issues?status=closed');
    const data = await body<{ issues: Issue[] }>(res);
    expect(data.issues.map((i) => i.title)).toEqual(['b']);
  });

  it('answers an unknown status with a 400', async () => {
    const { app } = testApp();
    const res = await sendJson(app, 'GET', '/api/issues?status=opne');
    expect(res.status).toBe(400);
    expect(await body(res)).toEqual({ error: 'unknown status: opne' });
  });
});

describe('POST /api/issues', () => {
  it('creates an issue with defaults and the fixed clock', async () => {
    const { app } = testApp();
    const res = await sendJson(app, 'POST', '/api/issues', { title: 'Add search' });
    expect(res.status).toBe(201);
    const issue = await body<Issue>(res);
    expect(issue).toMatchObject({
      id: 1,
      title: 'Add search',
      body: '',
      status: 'open',
      due_date: null,
      created_at: '2026-11-29T09:00:00.000Z',
      updated_at: '2026-11-29T09:00:00.000Z',
      closed_at: null,
    });
  });

  it('answers a bad request with a plain error string', async () => {
    const { app } = testApp();
    const res = await sendJson(app, 'POST', '/api/issues', { body: 'no title' });
    expect(res.status).toBe(400);
    expect(await body(res)).toEqual({ error: 'title is required' });
  });
});

describe('GET /api/issues/:id', () => {
  it('returns the issue with its comments, oldest first', async () => {
    const { app, db } = testApp();
    const id = addIssue(db, { title: 'with notes' });
    addComment(db, id, 'Ines', 'first');
    addComment(db, id, 'Tomas', 'second');
    const res = await sendJson(app, 'GET', `/api/issues/${id}`);
    const issue = await body<Issue & { comments: Comment[] }>(res);
    expect(issue.title).toBe('with notes');
    expect(issue.comments.map((c) => c.body)).toEqual(['first', 'second']);
  });

  it('answers a missing issue with a coded 404', async () => {
    const { app } = testApp();
    const res = await sendJson(app, 'GET', '/api/issues/12');
    expect(res.status).toBe(404);
    expect(await body(res)).toEqual({
      error: { code: 'not_found', message: 'issue 12 not found' },
    });
  });
});

describe('PATCH, close, reopen and DELETE', () => {
  it('patches only the fields that were sent', async () => {
    const { app, db } = testApp();
    const id = addIssue(db, { title: 'before', body: 'keep me' });
    const res = await sendJson(app, 'PATCH', `/api/issues/${id}`, {
      title: 'after',
    });
    const issue = await body<Issue>(res);
    expect(issue.title).toBe('after');
    expect(issue.body).toBe('keep me');
    expect(issue.updated_at).toBe('2026-11-29T09:00:00.000Z');
  });

  it('closes and reopens', async () => {
    const { app, db } = testApp();
    const id = addIssue(db);
    const closed = await body<Issue>(
      await sendJson(app, 'POST', `/api/issues/${id}/close`),
    );
    expect(closed.status).toBe('closed');
    expect(closed.closed_at).toBe('2026-11-29T09:00:00.000Z');
    const reopened = await body<Issue>(
      await sendJson(app, 'POST', `/api/issues/${id}/reopen`),
    );
    expect(reopened.status).toBe('open');
    expect(reopened.closed_at).toBeNull();
  });

  it('deletes an issue and its comments', async () => {
    const { app, db } = testApp();
    const id = addIssue(db);
    addComment(db, id);
    const res = await sendJson(app, 'DELETE', `/api/issues/${id}`);
    expect(res.status).toBe(204);
    const left = db.prepare('SELECT COUNT(*) AS n FROM comments').get();
    expect((left as { n: number }).n).toBe(0);
    expect((await sendJson(app, 'DELETE', `/api/issues/${id}`)).status).toBe(404);
  });
});

describe('comments', () => {

  it('adds a comment and bumps the issue update time', async () => {
    const { app, db } = testApp();
    const id = addIssue(db, { updated_at: '2026-11-02T08:00:00.000Z' });
    const res = await sendJson(app, 'POST', `/api/issues/${id}/comments`, {
      author: 'Ines',
      body: 'Looks right to me.',
    });
    expect(res.status).toBe(201);
    const comment = await body<Comment>(res);
    expect(comment).toMatchObject({ issue_id: id, author: 'Ines' });
    expect(comment.created_at).toBe('2026-11-29T09:00:00.000Z');
    const row = db.prepare('SELECT updated_at FROM issues WHERE id = ?').get(id);
    expect((row as { updated_at: string }).updated_at).toBe(comment.created_at);
  });
});

describe('unknown routes and server errors', () => {
  it('answers an unknown API route with a coded 404', async () => {
    const { app } = testApp();
    const res = await sendJson(app, 'GET', '/api/nothing');
    expect(res.status).toBe(404);
    expect(await body(res)).toEqual({
      error: { code: 'not_found', message: 'no such route' },
    });
  });

  it('hides the cause of an unexpected failure', async () => {
    const { app, db } = testApp();
    db.exec('DROP TABLE comments');
    const id = addIssue(db);
    const res = await sendJson(app, 'GET', `/api/issues/${id}`);
    expect(res.status).toBe(500);
    expect(await body(res)).toEqual({
      error: { code: 'internal', message: 'internal error' },
    });
  });
});
