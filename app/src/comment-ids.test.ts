// The comments route takes an issue id of any length. A lost backslash once
// turned its pattern into /^[1-9]d*$/, which refused every id of two digits
// or more; this test keeps that from coming back.
import { describe, expect, it } from 'vitest';
import { addIssue, sendJson, testApp } from './testing.ts';
import type { Comment } from './types.ts';

describe('comments on an issue id of more than one digit', () => {
  it('posts to issues 10 and 12 and lists the comment of issue 10', async () => {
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
    const body = (await listed.json()) as { comments: Comment[] };
    expect(body.comments).toHaveLength(1);
  });
});
