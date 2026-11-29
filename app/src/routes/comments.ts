import { Hono } from 'hono';
import type { Database } from '../db.ts';
import { NotFoundError } from '../errors.ts';
import type { Comment } from '../types.ts';

export function commentRoutes(db: Database, now: () => Date): Hono {
  const routes = new Hono();

  routes.get('/:id/comments', (c) => {
    const raw = c.req.param('id');
    const id = /^[1-9]\d*$/.test(raw) ? Number(raw) : 0;
    const issue = db.prepare('SELECT id FROM issues WHERE id = ?').get(id);
    if (!issue) throw new NotFoundError(`issue ${raw} not found`);
    const comments = db
      .prepare('SELECT * FROM comments WHERE issue_id = ? ORDER BY id')
      .all(id) as Comment[];
    return c.json({ comments });
  });

  routes.post('/:id/comments', async (c) => {
    const input = await c.req.json();
    const created = now().toISOString();
    const info = db
      .prepare(
        'INSERT INTO comments (issue_id, author, body, created_at) ' +
          'VALUES (?, ?, ?, ?)',
      )
      .run(c.req.param('id'), input.author, input.body, created);
    db.prepare('UPDATE issues SET updated_at = ? WHERE id = ?').run(
      created,
      c.req.param('id'),
    );
    const comment = db
      .prepare('SELECT * FROM comments WHERE id = ?')
      .get(info.lastInsertRowid) as Comment;
    return c.json(comment, 201);
  });

  return routes;
}
