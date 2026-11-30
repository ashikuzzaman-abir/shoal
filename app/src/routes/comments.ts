import { Hono } from 'hono';
import type { Database } from '../db.ts';
import { NotFoundError } from '../errors.ts';
import { addComment, commentsOf, findComment } from '../repo/comments.ts';
import { issueExists } from '../repo/issues.ts';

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
    const id = addComment(db, {
      issueId: c.req.param('id'),
      author: input.author,
      body: input.body,
      createdAt: created,
    });
    return c.json(findComment(db, id), 201);
  });

  return routes;
}
