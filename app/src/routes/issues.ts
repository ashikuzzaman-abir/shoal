import { Hono } from 'hono';
import type { Context } from 'hono';
import type { Database } from '../db.ts';
import { todayUtc } from '../dates.ts';
import { HttpError, NotFoundError } from '../errors.ts';
import { LabelError, normaliseLabel } from '../labels.ts';
import { DEFAULT_PRIORITY, PriorityError, parsePriority } from '../priority.ts';
import type { Priority } from '../priority.ts';
import { commentsOf } from '../repo/comments.ts';
import {
  deleteIssue,
  findIssue,
  insertIssue,
  listIssues,
  setIssueStatus,
  updateIssue,
} from '../repo/issues.ts';
import { labelsFor } from '../repo/labels.ts';
import { searchIssues } from '../search.ts';
import { applyStatus } from '../status.ts';
import { StatusFilterError, parseStatusFilter } from '../status-filter.ts';
import type { Issue, LabelledIssue } from '../types.ts';
import { validateIssuePatch, validateNewIssue } from '../validate.ts';
import { changeEvent, emit } from '../webhooks/hooks.ts';
import { checkedAssignee } from './assignee.ts';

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

export function issueRoutes(
  db: Database,
  now: () => Date,
  today: () => string = () => todayUtc(now()),
): Hono {
  const routes = new Hono();

  function find(id: number): Issue {
    const issue = findIssue(db, id);
    if (!issue) throw new NotFoundError(`issue ${id} not found`);
    return issue;
  }

  function present(issue: Issue): LabelledIssue {
    return { ...issue, labels: labelsFor(db, [issue.id]).get(issue.id) ?? [] };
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
    const rawAssignee = c.req.query('assignee');
    const assignee = rawAssignee === undefined ? null : checkedAssignee(rawAssignee);
    const q = c.req.query('q') ?? '';
    const filter = { statuses, label, priority, assignee, limit, offset };
    const found =
      q.trim() !== '' ? searchIssues(db, { q, ...filter }) : listIssues(db, filter);
    const names = labelsFor(
      db,
      found.map((i) => i.id),
    );
    const issues = found.map((i) => ({ ...i, labels: names.get(i.id) ?? [] }));
    return c.json({ issues, count: issues.length });
  });

  routes.post('/', async (c) => {
    const stamp = now();
    const checked = validateNewIssue(await readJson(c), today());
    if (!checked.ok) return c.json({ error: checked.error }, 400);
    const v = checked.value;
    const iso = stamp.toISOString();
    // The issue and its webhook deliveries are saved together or not at all.
    const id = db.transaction(() => {
      const id = insertIssue(db, {
        title: v.title,
        body: v.body,
        status: v.status,
        priority: v.priority ?? DEFAULT_PRIORITY,
        due_date: v.due_date,
        created_at: iso,
        closed_at: v.status === 'closed' ? iso : null,
      });
      emit(db, 'issue.created', { issue: present(find(id)) }, iso);
      return id;
    })();
    return c.json(present(find(id)), 201);
  });

  routes.get('/:id', (c) => {
    const issue = find(parseId(c.req.param('id')));
    return c.json({ ...present(issue), comments: commentsOf(db, issue.id) });
  });

  routes.patch('/:id', async (c) => {
    const current = find(parseId(c.req.param('id')));
    const stamp = now();
    const checked = validateIssuePatch(await readJson(c), today());
    if (!checked.ok) return c.json({ error: checked.error }, 400);
    const iso = stamp.toISOString();
    const next = { ...current, ...checked.value };
    const moved = applyStatus(current, next.status, iso);
    db.transaction(() => {
      updateIssue(db, current.id, {
        title: next.title,
        body: next.body,
        status: moved.status,
        priority: next.priority,
        due_date: next.due_date,
        closed_at: moved.closed_at,
        updated_at: iso,
      });
      const event = changeEvent(current.status, moved.status);
      emit(db, event, { issue: present(find(current.id)) }, iso);
    })();
    return c.json(present(find(current.id)));
  });

  routes.post('/:id/close', (c) => {
    const current = find(parseId(c.req.param('id')));
    const iso = now().toISOString();
    const moved = applyStatus(current, 'closed', iso);
    db.transaction(() => {
      setIssueStatus(db, current.id, moved, iso);
      const event = changeEvent(current.status, moved.status);
      emit(db, event, { issue: present(find(current.id)) }, iso);
    })();
    return c.json(present(find(current.id)));
  });

  routes.post('/:id/reopen', (c) => {
    const current = find(parseId(c.req.param('id')));
    const iso = now().toISOString();
    const moved = applyStatus(current, 'open', iso);
    db.transaction(() => {
      setIssueStatus(db, current.id, moved, iso);
      const event = changeEvent(current.status, moved.status);
      emit(db, event, { issue: present(find(current.id)) }, iso);
    })();
    return c.json(present(find(current.id)));
  });

  routes.delete('/:id', (c) => {
    const issue = find(parseId(c.req.param('id')));
    deleteIssue(db, issue.id);
    return c.body(null, 204);
  });

  return routes;
}
