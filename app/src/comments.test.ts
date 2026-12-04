import { describe, expect, it } from 'vitest';
import { NOW, addComment, addIssue, sendJson, testApp } from './testing.ts';
import type { Comment } from './types.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Body = any;

const count = (db: ReturnType<typeof testApp>['db']): number =>
  (db.prepare('SELECT COUNT(*) AS n FROM comments').get() as { n: number }).n;

describe('POST /api/issues/:id/comments', () => {
  it('stores a valid comment with the trimmed author and server time', async () => {
    const { app, db } = testApp();
    const id = addIssue(db);
    const res = await sendJson(app, 'POST', `/api/issues/${id}/comments`, {
      author: ' Ines ',
      body: 'Seen it.',
      created_at: '1999-01-01T00:00:00.000Z',
    });
    expect(res.status).toBe(201);
    const comment = (await res.json()) as Comment;
    expect(comment).toMatchObject({
      issue_id: id,
      author: 'Ines',
      body: 'Seen it.',
    });
    expect(comment.created_at).toBe(NOW.toISOString());
  });

  it('answers a bad field with 400 naming the field, storing nothing', async () => {
    const { app, db } = testApp();
    const id = addIssue(db, { updated_at: '2026-11-01T08:00:00.000Z' });
    const cases: [unknown, string][] = [
      [{ body: 'hi' }, 'author is required'],
      [{ author: 'Ines', body: '  ' }, 'body is required'],
      [
        { author: 'a'.repeat(101), body: 'hi' },
        'author must be at most 100 characters',
      ],
      [
        { author: 'Ines', body: 'b'.repeat(10_001) },
        'body must be at most 10000 characters',
      ],
      [[], 'request body must be a JSON object'],
    ];
    for (const [input, message] of cases) {
      const res = await sendJson(app, 'POST', `/api/issues/${id}/comments`, input);
      expect(res.status).toBe(400);
      expect(((await res.json()) as Body).error).toEqual({
        code: 'invalid_input',
        message,
      });
    }
    expect(count(db)).toBe(0);
    const row = db.prepare('SELECT updated_at FROM issues WHERE id = ?').get(id);
    expect((row as { updated_at: string }).updated_at).toBe(
      '2026-11-01T08:00:00.000Z',
    );
  });

  it('answers a body that is not JSON with 400 invalid_json', async () => {
    const { app, db } = testApp();
    const id = addIssue(db);
    for (const raw of ['{"author":', 'author=Ines', '']) {
      const res = await sendJson(app, 'POST', `/api/issues/${id}/comments`, raw);
      expect(res.status).toBe(400);
      expect(((await res.json()) as Body).error.code).toBe('invalid_json');
    }
    expect(count(db)).toBe(0);
  });

  it('answers 404 for a missing issue before it looks at the body', async () => {
    const { app, db } = testApp();
    addIssue(db);
    for (const body of [{ author: 'Ines', body: 'hi' }, {}, 'not json']) {
      const res = await sendJson(app, 'POST', '/api/issues/42/comments', body);
      expect(res.status).toBe(404);
      expect(((await res.json()) as Body).error).toEqual({
        code: 'not_found',
        message: 'issue 42 not found',
      });
    }
    for (const id of ['abc', '0', '-3', '1.5', '007']) {
      const res = await sendJson(app, 'POST', `/api/issues/${id}/comments`, {
        author: 'Ines',
        body: 'hi',
      });
      expect(res.status, id).toBe(404);
    }
    expect(count(db)).toBe(0);
  });

  it('takes an issue id of more than one digit', async () => {
    const { app, db } = testApp();
    for (let n = 0; n < 12; n += 1) addIssue(db);
    for (const id of [10, 12]) {
      const res = await sendJson(app, 'POST', `/api/issues/${id}/comments`, {
        author: 'Ines',
        body: 'hi',
      });
      expect(res.status, `issue ${id}`).toBe(201);
      expect(((await res.json()) as Comment).issue_id).toBe(id);
    }
    const listed = await app.request('/api/issues/10/comments');
    expect(listed.status).toBe(200);
    expect(((await listed.json()) as Body).comments).toHaveLength(1);
  });

  it('sends no webhook for a refused comment', async () => {
    const { app, db } = testApp();
    const id = addIssue(db);
    const sub = await sendJson(app, 'POST', '/api/webhooks', {
      url: 'http://127.0.0.1:9/hook',
      events: ['comment.created'],
    });
    expect(sub.status).toBeLessThan(300);
    const before = (
      db.prepare('SELECT COUNT(*) AS n FROM webhook_deliveries').get() as {
        n: number;
      }
    ).n;
    await sendJson(app, 'POST', `/api/issues/${id}/comments`, { body: 'no author' });
    const mid = (
      db.prepare('SELECT COUNT(*) AS n FROM webhook_deliveries').get() as {
        n: number;
      }
    ).n;
    expect(mid).toBe(before);
    await sendJson(app, 'POST', `/api/issues/${id}/comments`, {
      author: 'Ines',
      body: 'ok',
    });
    const after = (
      db.prepare('SELECT COUNT(*) AS n FROM webhook_deliveries').get() as {
        n: number;
      }
    ).n;
    expect(after).toBe(before + 1);
  });

  it('lists comments oldest first and 404s a missing issue on GET', async () => {
    const { app, db } = testApp();
    const id = addIssue(db);
    addComment(db, id, 'Ines', 'first');
    addComment(db, id, 'Tomas', 'second');
    const res = await app.request(`/api/issues/${id}/comments`);
    expect(
      ((await res.json()) as Body).comments.map((c: Comment) => c.body),
    ).toEqual(['first', 'second']);
    expect((await app.request('/api/issues/9/comments')).status).toBe(404);
  });
});
