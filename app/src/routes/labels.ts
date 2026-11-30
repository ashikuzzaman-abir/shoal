import { Hono } from 'hono';
import type { Context } from 'hono';
import type { Database } from '../db.ts';
import { HttpError, NotFoundError } from '../errors.ts';
import { LabelError, MAX_LABELS, normaliseLabel } from '../labels.ts';
import { issueExists } from '../repo/issues.ts';
import {
  attachLabel,
  detachLabel,
  hasLabel,
  labelCount,
  labelTotals,
  labelsOf,
} from '../repo/labels.ts';

async function readJson(c: Context): Promise<unknown> {
  try {
    return await c.req.json();
  } catch {
    return null;
  }
}

function checkedName(raw: string): string {
  try {
    return normaliseLabel(raw);
  } catch (err) {
    if (err instanceof LabelError) {
      throw new HttpError(400, 'invalid_label', err.message);
    }
    throw err;
  }
}

export function labelRoutes(db: Database, now: () => Date): Hono {
  const routes = new Hono();

  function issueId(raw: string): number {
    const id = /^[1-9]\d*$/.test(raw) ? Number(raw) : 0;
    if (!issueExists(db, id)) throw new NotFoundError(`issue ${raw} not found`);
    return id;
  }

  routes.get('/labels', (c) => {
    const labels = labelTotals(db);
    return c.json({ labels, count: labels.length });
  });

  routes.get('/issues/:id/labels', (c) => {
    const id = issueId(c.req.param('id'));
    return c.json({ labels: labelsOf(db, id) });
  });

  routes.post('/issues/:id/labels', async (c) => {
    const id = issueId(c.req.param('id'));
    const input = await readJson(c);
    if (input === null || typeof input !== 'object' || Array.isArray(input)) {
      throw new HttpError(
        400,
        'invalid_request',
        'request body must be a JSON object',
      );
    }
    const given = (input as { name?: unknown }).name;
    if (typeof given !== 'string' || given.trim() === '') {
      throw new HttpError(400, 'invalid_request', 'name is required');
    }
    const name = checkedName(given);

    if (hasLabel(db, id, name)) return c.json({ labels: labelsOf(db, id) }, 200);

    if (labelCount(db, id) >= MAX_LABELS) {
      throw new HttpError(
        400,
        'too_many_labels',
        `issue ${id} already has ${MAX_LABELS} labels`,
      );
    }

    attachLabel(db, id, name, now().toISOString());
    return c.json({ labels: labelsOf(db, id) }, 201);
  });

  routes.delete('/issues/:id/labels/:name', (c) => {
    const id = issueId(c.req.param('id'));
    const name = checkedName(c.req.param('name'));
    if (!detachLabel(db, id, name, now().toISOString())) {
      throw new NotFoundError(`issue ${id} has no label ${name}`);
    }
    return c.json({ labels: labelsOf(db, id) });
  });

  return routes;
}
