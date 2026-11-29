import { Hono } from 'hono';
import type { Context } from 'hono';
import type { Database } from '../db.ts';
import { todayUtc } from '../dates.ts';
import { HttpError, NotFoundError } from '../errors.ts';
import { LabelError, groupLabels, normaliseLabel } from '../labels.ts';
import { DEFAULT_PRIORITY, PriorityError, parsePriority } from '../priority.ts';
import type { Priority } from '../priority.ts';
import { searchIssues } from '../search.ts';
import { applyStatus } from '../status.ts';
import { StatusFilterError, parseStatusFilter } from '../status-filter.ts';
import type { Comment, Issue, LabelledIssue } from '../types.ts';
import { validateIssuePatch, validateNewIssue } from '../validate.ts';

function parseId(raw: string): number {
  if (!/^[1-9]\d*$/.test(raw)) throw new NotFoundError(`issue ${raw} not found`);
  return Number(raw);
}

function parseCount(raw: string | undefined, fallback: number): number | null {
  if (raw === undefined) return fallback;
  return /^\d{1,9}$/.test(raw) ? Number(raw) : null;
}

async function readJson(c: Context): Promise<unknown> {
  try {
    return await c.req.json();
  } catch {
    return null;
  }
}

export function issueRoutes(db: Database, now: () => Date): Hono {
  const routes = new Hono();

  function find(id: number): Issue {
    const row = db.prepare('SELECT * FROM issues WHERE id = ?').get(id);
    if (!row) throw new NotFoundError(`issue ${id} not found`);
    return row as Issue;
  }

  function labelsOf(ids: number[]): Map<number, string[]> {
    if (ids.length === 0) return new Map();
    const marks = ids.map(() => '?').join(', ');
    const rows = db
      .prepare(
        'SELECT il.issue_id AS issue_id, l.name AS name FROM issue_labels il ' +
          'JOIN labels l ON l.id = il.label_id ' +
          `WHERE il.issue_id IN (${marks}) ORDER BY l.name`,
      )
      .all(...ids) as { issue_id: number; name: string }[];
    return groupLabels(rows);
  }

  function present(issue: Issue): LabelledIssue {
    return { ...issue, labels: labelsOf([issue.id]).get(issue.id) ?? [] };
  }

  routes.get('/', (c) => {
    let statuses;
    try {
      statuses = parseStatusFilter(c.req.query('status'));
    } catch (err) {
      if (err instanceof StatusFilterError) {
        return c.json({ error: err.message }, 400);
      }
      throw err;
    }
    const limit = parseCount(c.req.query('limit'), 50);
    if (limit === null || limit < 1 || limit > 200) {
      return c.json({ error: 'limit must be between 1 and 200' }, 400);
    }
    const offset = parseCount(c.req.query('offset'), 0);
    if (offset === null) {
      return c.json({ error: 'offset must be 0 or more' }, 400);
    }
    const rawLabel = c.req.query('label');
    let label: string | null = null;
    if (rawLabel !== undefined) {
      try {
        label = normaliseLabel(rawLabel);
      } catch (err) {
        if (err instanceof LabelError) {
          throw new HttpError(400, 'invalid_label', err.message);
        }
        throw err;
      }
    }
    const rawPriority = c.req.query('priority');
    let priority: Priority | null = null;
    if (rawPriority !== undefined) {
      try {
        priority = parsePriority(rawPriority);
      } catch (err) {
        if (err instanceof PriorityError) {
          throw new HttpError(400, 'invalid_priority', err.message);
        }
        throw err;
      }
    }
    const q = c.req.query('q') ?? '';
    const marks = statuses.map(() => '?').join(', ');
    const onLabel =
      label === null
        ? ''
        : 'AND id IN (SELECT il.issue_id FROM issue_labels il ' +
          'JOIN labels l ON l.id = il.label_id WHERE l.name = ?) ';
    const onPriority = priority === null ? '' : 'AND priority = ? ';
    const found =
      q.trim() !== ''
        ? searchIssues(db, { q, statuses, label, priority, limit, offset })
        : (db
            .prepare(
              `SELECT * FROM issues WHERE status IN (${marks}) ${onLabel}` +
                onPriority +
                'ORDER BY updated_at DESC, id DESC LIMIT ? OFFSET ?',
            )
            .all(
              ...statuses,
              ...(label === null ? [] : [label]),
              ...(priority === null ? [] : [priority]),
              limit,
              offset,
            ) as Issue[]);
    const names = labelsOf(found.map((i) => i.id));
    const issues = found.map((i) => ({ ...i, labels: names.get(i.id) ?? [] }));
    return c.json({ issues, count: issues.length });
  });

  routes.post('/', async (c) => {
    const stamp = now();
    const checked = validateNewIssue(await readJson(c), todayUtc(stamp));
    if (!checked.ok) return c.json({ error: checked.error }, 400);
    const v = checked.value;
    const iso = stamp.toISOString();
    const closedAt = v.status === 'closed' ? iso : null;
    const info = db
      .prepare(
        'INSERT INTO issues (title, body, status, priority, due_date, ' +
          'created_at, updated_at, closed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .run(
        v.title,
        v.body,
        v.status,
        v.priority ?? DEFAULT_PRIORITY,
        v.due_date,
        iso,
        iso,
        closedAt,
      );
    return c.json(present(find(Number(info.lastInsertRowid))), 201);
  });

  routes.get('/:id', (c) => {
    const issue = find(parseId(c.req.param('id')));
    const comments = db
      .prepare('SELECT * FROM comments WHERE issue_id = ? ORDER BY id')
      .all(issue.id) as Comment[];
    return c.json({ ...present(issue), comments });
  });

  routes.patch('/:id', async (c) => {
    const current = find(parseId(c.req.param('id')));
    const stamp = now();
    const checked = validateIssuePatch(await readJson(c), todayUtc(stamp));
    if (!checked.ok) return c.json({ error: checked.error }, 400);
    const iso = stamp.toISOString();
    const next = { ...current, ...checked.value };
    const moved = applyStatus(current, next.status, iso);
    db.prepare(
      'UPDATE issues SET title = ?, body = ?, status = ?, priority = ?, ' +
        'due_date = ?, closed_at = ?, updated_at = ? WHERE id = ?',
    ).run(
      next.title,
      next.body,
      moved.status,
      next.priority,
      next.due_date,
      moved.closed_at,
      iso,
      current.id,
    );
    return c.json(present(find(current.id)));
  });

  routes.post('/:id/close', (c) => {
    const current = find(parseId(c.req.param('id')));
    const iso = now().toISOString();
    const moved = applyStatus(current, 'closed', iso);
    db.prepare(
      'UPDATE issues SET status = ?, closed_at = ?, updated_at = ? WHERE id = ?',
    ).run(moved.status, moved.closed_at, iso, current.id);
    return c.json(present(find(current.id)));
  });

  routes.post('/:id/reopen', (c) => {
    const current = find(parseId(c.req.param('id')));
    const iso = now().toISOString();
    const moved = applyStatus(current, 'open', iso);
    db.prepare(
      'UPDATE issues SET status = ?, closed_at = ?, updated_at = ? WHERE id = ?',
    ).run(moved.status, moved.closed_at, iso, current.id);
    return c.json(present(find(current.id)));
  });

  routes.delete('/:id', (c) => {
    const issue = find(parseId(c.req.param('id')));
    db.prepare('DELETE FROM issues WHERE id = ?').run(issue.id);
    return c.body(null, 204);
  });

  return routes;
}
