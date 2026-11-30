import { Hono } from 'hono';
import type { Database } from '../db.ts';
import { NotFoundError } from '../errors.ts';
import { addComment, commentsOf, findComment } from '../repo/comments.ts';
import { issueExists } from '../repo/issues.ts';
import { emit } from '../webhooks/hooks.ts';

export function commentRoutes(db: Database, now: () => Date): Hono {
  const routes = new Hono();

  routes.get('/:id/comments', (c) => {
    const raw = c.req.param('id');
    const id = /^[1-9]\d*$/.test(raw) ? Number(raw) : 0;
    if (!issueExists(db, id)) throw new NotFoundError(`issue ${raw} not found`);
    return c.json({ comments: commentsOf(db, id) });
  });

  routes.post('/:id/comments', async (c) => {
    const input = await c.req.json();
    const created = now().toISOString();
    const comment = db.transaction(() => {
      const id = addComment(db, {
        issueId: c.req.param('id'),
        author: input.author,
        body: input.body,
        createdAt: created,
      });
      const comment = findComment(db, id);
      emit(db, 'comment.created', { comment }, created);
      return comment;
    })();
    return c.json(comment, 201);
  });

  return routes;
}
