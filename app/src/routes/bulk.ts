// POST /api/issues/import and POST /api/issues/bulk-label. Both answer 200
// with one result per item, so one bad item never fails the whole batch.
// Errors in the request itself are thrown as HttpError.
import { Hono } from 'hono';
import type { Context } from 'hono';
import { MAX_ITEMS, bulkLabel, importIssues } from '../bulk.ts';
import type { Database } from '../db.ts';
import { HttpError } from '../errors.ts';

async function readJson(c: Context): Promise<unknown> {
  try {
    return await c.req.json();
  } catch {
    return null;
  }
}

// The list under `key` in a JSON object body, at most MAX_ITEMS long.
async function readList(c: Context, key: string): Promise<unknown[]> {
  const input = await readJson(c);
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    throw new HttpError(
      400,
      'invalid_request',
      'request body must be a JSON object',
    );
  }
  const list = (input as Record<string, unknown>)[key];
  if (!Array.isArray(list)) {
    throw new HttpError(400, 'invalid_request', `${key} must be a list`);
  }
  if (list.length > MAX_ITEMS) {
    throw new HttpError(
      400,
      'too_many_items',
      `at most ${MAX_ITEMS} items in one request`,
    );
  }
  return list;
}

export function bulkRoutes(
  db: Database,
  now: () => Date,
  today?: () => string,
): Hono {
  const routes = new Hono();

  routes.post('/import', async (c) => {
    const issues = await readList(c, 'issues');
    return c.json(await importIssues(db, issues, { now, today }));
  });

  routes.post('/bulk-label', async (c) => {
    const items = await readList(c, 'items');
    return c.json(await bulkLabel(db, items, { now }));
  });

  return routes;
}
