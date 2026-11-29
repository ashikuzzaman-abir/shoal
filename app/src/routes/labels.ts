import { Hono } from 'hono';
import type { Context } from 'hono';
import type { Database } from '../db.ts';
import { HttpError, NotFoundError } from '../errors.ts';
import { LabelError, MAX_LABELS, normaliseLabel } from '../labels.ts';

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
    const row = db.prepare('SELECT id FROM issues WHERE id = ?').get(id);
    if (!row) throw new NotFoundError(`issue ${raw} not found`);
    return id;
  }

  function namesOf(id: number): string[] {
    const rows = db
      .prepare(
        'SELECT l.name FROM labels l ' +
          'JOIN issue_labels il ON il.label_id = l.id ' +
          'WHERE il.issue_id = ? ORDER BY l.name',
      )
      .all(id) as { name: string }[];
    return rows.map((r) => r.name);
  }

  routes.get('/labels', (c) => {
    const labels = db
      .prepare(
        'SELECT l.name AS name, COUNT(il.issue_id) AS issue_count ' +
          'FROM labels l LEFT JOIN issue_labels il ON il.label_id = l.id ' +
          'GROUP BY l.id ORDER BY l.name',
      )
      .all();
    return c.json({ labels, count: labels.length });
  });

  routes.get('/issues/:id/labels', (c) => {
    const id = issueId(c.req.param('id'));
    return c.json({ labels: namesOf(id) });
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

    const attached = db
      .prepare(
        'SELECT 1 FROM issue_labels il JOIN labels l ON l.id = il.label_id ' +
          'WHERE il.issue_id = ? AND l.name = ?',
      )
      .get(id, name);
    if (attached) return c.json({ labels: namesOf(id) }, 200);

    const count = db
      .prepare('SELECT COUNT(*) AS n FROM issue_labels WHERE issue_id = ?')
      .get(id) as { n: number };
    if (count.n >= MAX_LABELS) {
      throw new HttpError(
        400,
        'too_many_labels',
        `issue ${id} already has ${MAX_LABELS} labels`,
      );
    }

    const iso = now().toISOString();
    db.transaction(() => {
      db.prepare(
        'INSERT OR IGNORE INTO labels (name, created_at) VALUES (?, ?)',
      ).run(name, iso);
      const label = db
        .prepare('SELECT id FROM labels WHERE name = ?')
        .get(name) as { id: number };
      db.prepare(
        'INSERT INTO issue_labels (issue_id, label_id, created_at) ' +
          'VALUES (?, ?, ?)',
      ).run(id, label.id, iso);
      db.prepare('UPDATE issues SET updated_at = ? WHERE id = ?').run(iso, id);
    })();
    return c.json({ labels: namesOf(id) }, 201);
  });

  routes.delete('/issues/:id/labels/:name', (c) => {
    const id = issueId(c.req.param('id'));
    const name = checkedName(c.req.param('name'));
    const iso = now().toISOString();
    const removed = db.transaction(() => {
      const info = db
        .prepare(
          'DELETE FROM issue_labels WHERE issue_id = ? AND label_id IN ' +
            '(SELECT id FROM labels WHERE name = ?)',
        )
        .run(id, name);
      if (info.changes === 0) return false;
      db.prepare('UPDATE issues SET updated_at = ? WHERE id = ?').run(iso, id);
      return true;
    })();
    if (!removed) {
      throw new NotFoundError(`issue ${id} has no label ${name}`);
    }
    return c.json({ labels: namesOf(id) });
  });

  return routes;
}
