import { Hono } from 'hono';
import type { Context } from 'hono';
import { html } from 'hono/html';
import type { Database } from '../db.ts';
import { todayUtc } from '../dates.ts';
import { formatDueLabel, isOverdue } from '../due-labels.ts';
import { LabelError, groupLabels, normaliseLabel } from '../labels.ts';
import { DEFAULT_PRIORITY, PRIORITIES, isPriority } from '../priority.ts';
import type { Priority } from '../priority.ts';
import { searchIssues } from '../search.ts';
import { applyStatus } from '../status.ts';
import {
  FILTERS,
  STATUS_LABELS,
  StatusFilterError,
  currentFilter,
  parseStatusFilter,
} from '../status-filter.ts';
import { STATUSES, isStatus } from '../types.ts';
import type { Comment, Issue, Status } from '../types.ts';
import { validateNewIssue } from '../validate.ts';
import { layout } from './layout.ts';
import type { Html } from './layout.ts';

type Fields = Record<string, string>;

export function messagePage(title: string, message: string): Html {
  return layout(
    title,
    html`<h1>${title}</h1>
<p data-testid="page-message">${message}</p>
<p><a href="/issues">Back to the list</a></p>`,
  );
}

export function notFoundPage(): Html {
  return messagePage('Not found', 'There is nothing at this address.');
}

function dueLabel(issue: Issue, today: string): Html {
  if (issue.due_date === null) return html`<span class="muted">none</span>`;
  const label = formatDueLabel(issue.due_date, today);
  const late = isOverdue(issue.due_date, today, issue.status);
  return html`<span class="${late ? 'overdue' : ''}">${label}</span>`;
}

// One link per label, each to the list filtered by that label.
function labelLinks(names: string[], none: Html | string): Html {
  if (names.length === 0) return html`${none}`;
  const links = names.map(
    (name) => html`<a data-testid="label" href="/issues?label=${
      encodeURIComponent(name)
    }">${name}</a> `,
  );
  return html`${links}`;
}

function statusTag(status: Status): Html {
  const cls = `status status-${status}`;
  return html`<span class="${cls}" data-testid="issue-status">${
    STATUS_LABELS[status]
  }</span>`;
}

function priorityClass(priority: Priority): string {
  return `priority priority-${priority}`;
}

function priorityTag(priority: Priority): Html {
  return html`<span class="${priorityClass(priority)}"
    data-testid="issue-priority">${priority}</span>`;
}

// The options of the new-issue form's priority field. A value that is not
// a priority (from a refused form) falls back to the default.
function priorityOptions(raw: string | undefined): Html {
  const chosen = isPriority(raw) ? raw : DEFAULT_PRIORITY;
  const options = PRIORITIES.map(
    (p) => html`<option value="${p}" ${p === chosen ? 'selected' : ''}
      >${p}</option>`,
  );
  return html`${options}`;
}

// The search box above the list. It sends the page's other filters along
// as hidden fields, so a search keeps them.
function searchForm(
  q: string,
  status: string | undefined,
  label: string | null,
): Html {
  const keepStatus =
    status === undefined || status.trim() === ''
      ? ''
      : html`<input type="hidden" name="status" value="${status}">`;
  const keepLabel =
    label === null ? '' : html`<input type="hidden" name="label" value="${label}">`;
  return html`<form class="search" method="get" action="/issues" role="search"
  data-testid="search-form">
  <label>Search <input type="search" name="q" value="${q}"
    data-testid="search-input"></label>
  ${keepStatus}${keepLabel}
  <button type="submit">Search</button>
</form>`;
}

async function readForm(c: Context): Promise<Fields> {
  const raw = await c.req.parseBody();
  const out: Fields = {};
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === 'string') out[key] = value;
  }
  return out;
}

function formPage(values: Fields, error: string | null): Html {
  const errorBox = error
    ? html`<p class="error" role="alert" data-testid="form-error">${error}</p>`
    : '';
  return layout(
    'New issue',
    html`<h1>New issue</h1>
${errorBox}
<form class="stack" method="post" action="/issues" data-testid="issue-form">
  <label>Title
    <input name="title" value="${values.title ?? ''}" maxlength="300" required>
  </label>
  <label>Description
    <textarea name="body">${values.body ?? ''}</textarea>
  </label>
  <label>Due date
    <input name="due_date" value="${values.due_date ?? ''}"
      placeholder="2026-12-15, today, tomorrow, +3d, +2w">
  </label>
  <label>Priority
    <select name="priority">${priorityOptions(values.priority)}</select>
  </label>
  <div class="actions"><button type="submit">Create issue</button></div>
</form>`,
  );
}

export function webRoutes(db: Database, now: () => Date): Hono {
  const routes = new Hono();

  function findIssue(raw: string): Issue | null {
    if (!/^[1-9]\d*$/.test(raw)) return null;
    const row = db.prepare('SELECT * FROM issues WHERE id = ?').get(Number(raw));
    return (row as Issue | undefined) ?? null;
  }

  function detailPage(
    issue: Issue,
    notice: { error: string; values: Fields } | null = null,
  ): Html {
    const today = todayUtc(now());
    const comments = db
      .prepare('SELECT * FROM comments WHERE issue_id = ? ORDER BY id')
      .all(issue.id) as Comment[];
    const labelRows = db
      .prepare(
        'SELECT l.name FROM labels l ' +
          'JOIN issue_labels il ON il.label_id = l.id ' +
          'WHERE il.issue_id = ? ORDER BY l.name',
      )
      .all(issue.id) as { name: string }[];
    const items = comments.map(
      (cm) => html`<li data-testid="comment">
  <strong>${cm.author}</strong>
  <span class="muted">${cm.created_at.slice(0, 16).replace('T', ' ')} UTC</span>
  <div class="body-text">${cm.body}</div>
</li>`,
    );
    const buttons = STATUSES.map(
      (s) => html`<button class="secondary" name="status" value="${s}"
        data-testid="set-status-${s}" ${s === issue.status ? 'disabled' : ''}
        >${STATUS_LABELS[s]}</button>`,
    );
    const errorBox = notice
      ? html`<p class="error" role="alert" data-testid="form-error">${
          notice.error
        }</p>`
      : '';
    const draft = notice?.values ?? {};
    return layout(
      `#${issue.id} ${issue.title}`,
      html`<h1 data-testid="issue-title">${issue.title}</h1>
<p>
  ${statusTag(issue.status)}
  <span>Priority: ${priorityTag(issue.priority)}</span>
  <span data-testid="issue-due">Due: ${
    issue.due_date === null ? 'none' : dueLabel(issue, today)
  }</span>
</p>
<p class="labels" data-testid="issue-labels">Labels: ${labelLinks(
  labelRows.map((r) => r.name),
  html`<span class="muted">none</span>`,
)}</p>
<div class="card body-text">${issue.body || '(no description)'}</div>
<p class="muted">Created ${issue.created_at} - updated ${issue.updated_at}</p>
<form class="actions" method="post" action="/issues/${issue.id}/status">
  ${buttons}
</form>
<h2>Comments (${comments.length})</h2>
<ul class="comments">${items}</ul>
<h2>Add a comment</h2>
${errorBox}
<form class="stack" method="post" action="/issues/${issue.id}/comments"
  data-testid="comment-form">
  <label>Author <input name="author" value="${draft.author ?? ''}" required></label>
  <label>Comment
    <textarea name="body" required>${draft.body ?? ''}</textarea>
  </label>
  <div class="actions"><button type="submit">Add comment</button></div>
</form>`,
    );
  }

  routes.get('/', (c) => c.redirect('/issues', 302));

  routes.get('/issues', (c) => {
    const raw = c.req.query('status');
    let statuses: Status[];
    try {
      statuses = parseStatusFilter(raw);
    } catch (err) {
      if (err instanceof StatusFilterError) {
        return c.html(messagePage('Bad filter', err.message), 400);
      }
      throw err;
    }
    const rawLabel = c.req.query('label');
    let only: string | null = null;
    if (rawLabel !== undefined) {
      try {
        only = normaliseLabel(rawLabel);
      } catch (err) {
        if (err instanceof LabelError) {
          return c.html(messagePage('Bad filter', err.message), 400);
        }
        throw err;
      }
    }
    const today = todayUtc(now());
    const q = c.req.query('q') ?? '';
    const marks = statuses.map(() => '?').join(', ');
    const onLabel =
      only === null
        ? ''
        : 'AND id IN (SELECT il.issue_id FROM issue_labels il ' +
          'JOIN labels l ON l.id = il.label_id WHERE l.name = ?) ';
    const issues =
      q.trim() !== ''
        ? searchIssues(db, { q, statuses, label: only, limit: 200 })
        : (db
            .prepare(
              `SELECT * FROM issues WHERE status IN (${marks}) ${onLabel}` +
                'ORDER BY updated_at DESC, id DESC LIMIT 200',
            )
            .all(...statuses, ...(only === null ? [] : [only])) as Issue[]);
    const ids = issues.map((i) => i.id);
    const labelMarks = ids.map(() => '?').join(', ');
    const labelRows =
      ids.length === 0
        ? []
        : (db
            .prepare(
              'SELECT il.issue_id AS issue_id, l.name AS name ' +
                'FROM issue_labels il JOIN labels l ON l.id = il.label_id ' +
                `WHERE il.issue_id IN (${labelMarks}) ORDER BY l.name`,
            )
            .all(...ids) as { issue_id: number; name: string }[]);
    const labelsByIssue = groupLabels(labelRows);
    const current = currentFilter(raw);
    const links = FILTERS.map((f) => {
      const page = f.key === current ? 'page' : 'false';
      return html`<a href="/issues${f.query}" aria-current="${page}"
        data-testid="filter-${f.key}">${f.label}</a>`;
    });
    const rows = issues.map((issue) => {
      const count = (
        db
          .prepare('SELECT COUNT(*) AS n FROM comments WHERE issue_id = ?')
          .get(issue.id) as { n: number }
      ).n;
      return html`<tr data-testid="issue-row" data-issue-id="${issue.id}">
  <td>${issue.id}</td>
  <td><a href="/issues/${issue.id}">${issue.title}</a></td>
  <td class="labels">${labelLinks(labelsByIssue.get(issue.id) ?? [], '')}</td>
  <td>${statusTag(issue.status)}</td>
  <td class="${priorityClass(issue.priority)}" data-testid="issue-priority">${
    issue.priority
  }</td>
  <td>${dueLabel(issue, today)}</td>
  <td>${count}</td>
  <td>${issue.updated_at.slice(0, 10)}</td>
</tr>`;
    });
    const empty = issues.length === 0 ? html`<p>No issues match.</p>` : '';
    const labelNote =
      only === null
        ? ''
        : html`<p class="muted" data-testid="label-filter">Label: ${only}
  - <a href="/issues">show every label</a></p>`;
    return c.html(
      layout(
        'Issues',
        html`<h1>Issues</h1>
<nav class="filters" aria-label="Filter by status">${links}</nav>
${searchForm(q, raw, only)}
${labelNote}
<div class="table-wrap">
<table data-testid="issue-list">
  <thead><tr>
    <th>ID</th><th>Title</th><th>Labels</th><th>Status</th><th>Priority</th>
    <th>Due</th>
    <th>Comments</th><th>Updated</th>
  </tr></thead>
  <tbody>${rows}</tbody>
</table>
</div>
${empty}`,
      ),
    );
  });

  routes.get('/issues/new', (c) => c.html(formPage({}, null)));

  routes.post('/issues', async (c) => {
    const form = await readForm(c);
    const today = todayUtc(now());
    const checked = validateNewIssue(
      {
        title: form.title,
        body: form.body,
        due_date: form.due_date,
        priority: form.priority,
      },
      today,
    );
    if (!checked.ok) return c.html(formPage(form, checked.error), 400);
    const v = checked.value;
    const iso = now().toISOString();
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
        null,
      );
    return c.redirect(`/issues/${info.lastInsertRowid}`, 303);
  });

  routes.get('/issues/:id', (c) => {
    const issue = findIssue(c.req.param('id'));
    if (!issue) return c.html(notFoundPage(), 404);
    return c.html(detailPage(issue));
  });

  routes.post('/issues/:id/status', async (c) => {
    const issue = findIssue(c.req.param('id'));
    if (!issue) return c.html(notFoundPage(), 404);
    const form = await readForm(c);
    const next = form.status ?? '';
    if (!isStatus(next)) {
      return c.html(messagePage('Bad status', `unknown status: ${next}`), 400);
    }
    const iso = now().toISOString();
    const moved = applyStatus(issue, next, iso);
    db.prepare(
      'UPDATE issues SET status = ?, closed_at = ?, updated_at = ? WHERE id = ?',
    ).run(moved.status, moved.closed_at, iso, issue.id);
    return c.redirect(`/issues/${issue.id}`, 303);
  });

  routes.post('/issues/:id/comments', async (c) => {
    const issue = findIssue(c.req.param('id'));
    if (!issue) return c.html(notFoundPage(), 404);
    const form = await readForm(c);
    const author = (form.author ?? '').trim();
    const body = (form.body ?? '').trim();
    const problem =
      author === '' ? 'author is required'
      : body === '' ? 'comment text is required'
      : author.length > 100 ? 'author must be at most 100 characters'
      : body.length > 20_000 ? 'comment must be at most 20000 characters'
      : null;
    if (problem) {
      return c.html(detailPage(issue, { error: problem, values: form }), 400);
    }
    const iso = now().toISOString();
    db.prepare(
      'INSERT INTO comments (issue_id, author, body, created_at) ' +
        'VALUES (?, ?, ?, ?)',
    ).run(issue.id, author, body, iso);
    db.prepare('UPDATE issues SET updated_at = ? WHERE id = ?').run(iso, issue.id);
    return c.redirect(`/issues/${issue.id}`, 303);
  });

  return routes;
}
