import { Hono } from 'hono';
import type { Database } from '../db.ts';
import { HttpError, NotFoundError } from '../errors.ts';
import { addComment, commentsOf, findComment } from '../repo/comments.ts';
import { issueExists } from '../repo/issues.ts';
import { validateNewComment } from '../validate.ts';
import { emit } from '../webhooks/hooks.ts';

export function commentRoutes(db: Database, now: () => Date): Hono {
  const routes = new Hono();

  // The id in the path, when it is a positive whole number and an issue
  // with that id exists; a 404 otherwise.
  function existingIssue(raw: string): number {
    const id = /^[1-9]\d*$/.test(raw) ? Number(raw) : 0;
    if (!issueExists(db, id)) throw new NotFoundError(`issue ${raw} not found`);
    return id;
  }

  routes.get('/:id/comments', (c) => {
    const id = existingIssue(c.req.param('id'));
    return c.json({ comments: commentsOf(db, id) });
  });

  routes.post('/:id/comments', async (c) => {
    const issueId = existingIssue(c.req.param('id'));
    let input: unknown;
    try {
      input = await c.req.json();
    } catch {
      throw new HttpError(400, 'invalid_json', 'request body is not valid JSON');
    }
    const checked = validateNewComment(input);
    if (!checked.ok) throw new HttpError(400, 'invalid_input', checked.error);
    const created = now().toISOString();
    const comment = db.transaction(() => {
      const id = addComment(db, {
        issueId,
        author: checked.value.author,
        body: checked.value.body,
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
