// PUT and DELETE /api/issues/:id/assignee (docs/specs/assignee.md). Both
// answer with the whole issue, as PATCH does. Errors are thrown as
// HttpError and reach the client through app.onError.
import { Hono } from 'hono';
import type { Context } from 'hono';
import { ASSIGNEE_REQUIRED, AssigneeError, normaliseAssignee } from '../assignee.ts';
import type { Database } from '../db.ts';
import { HttpError, NotFoundError } from '../errors.ts';
import { findIssue, setAssignee } from '../repo/issues.ts';
import { labelsFor } from '../repo/labels.ts';
import type { Issue, LabelledIssue } from '../types.ts';

async function readJson(c: Context): Promise<unknown> {
  try {
    return await c.req.json();
  } catch {
    return null;
  }
}

// A name from a request or a query string, as a 400 when it is bad.
export function checkedAssignee(raw: string): string {
  try {
    return normaliseAssignee(raw);
  } catch (err) {
    if (err instanceof AssigneeError) {
      throw new HttpError(400, 'invalid_assignee', err.message);
    }
    throw err;
  }
}

export function assigneeRoutes(db: Database, now: () => Date): Hono {
  const routes = new Hono();

  function find(raw: string): Issue {
    const issue = /^[1-9]\d*$/.test(raw) ? findIssue(db, Number(raw)) : null;
    if (!issue) throw new NotFoundError(`issue ${raw} not found`);
    return issue;
  }

  function present(id: number): LabelledIssue {
    const issue = findIssue(db, id) as Issue;
    return { ...issue, labels: labelsFor(db, [id]).get(id) ?? [] };
  }

  routes.put('/issues/:id/assignee', async (c) => {
    const issue = find(c.req.param('id'));
    const input = await readJson(c);
    if (input === null || typeof input !== 'object' || Array.isArray(input)) {
      throw new HttpError(
        400,
        'invalid_request',
        'request body must be a JSON object',
      );
    }
    const given = (input as { assignee?: unknown }).assignee;
    if (typeof given !== 'string' || given.trim() === '') {
      throw new HttpError(400, 'invalid_request', ASSIGNEE_REQUIRED);
    }
    const name = checkedAssignee(given);
    if (issue.assignee !== name) {
      setAssignee(db, issue.id, name, now().toISOString());
    }
    return c.json(present(issue.id));
  });

  routes.delete('/issues/:id/assignee', (c) => {
    const issue = find(c.req.param('id'));
    if (issue.assignee !== null) {
      setAssignee(db, issue.id, null, now().toISOString());
    }
    return c.json(present(issue.id));
  });

  return routes;
}
