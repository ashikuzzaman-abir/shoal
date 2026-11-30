// The issues table. Every statement that reads or writes issues lives
// here; the API, the web view and the CLI call these functions instead of
// writing SQL themselves (docs/specs/repository-steps.md).
import type { Database } from '../db.ts';
import type { Priority } from '../priority.ts';
import type { Issue, Status } from '../types.ts';

export interface ListFilter {
  statuses: readonly Status[];
  label?: string | null;
  priority?: Priority | null;
  assignee?: string | null;
  limit: number;
  offset?: number;
}

// The fields of a new issue, already checked and stamped.
export interface NewIssueRow {
  title: string;
  body: string;
  status: Status;
  priority: Priority;
  due_date: string | null;
  created_at: string;
  closed_at: string | null;
}

// Every column a full edit writes.
export interface IssueChange {
  title: string;
  body: string;
  status: Status;
  priority: Priority;
  due_date: string | null;
  closed_at: string | null;
  updated_at: string;
}

// The SQL that limits a query on issues to one label name.
export const ON_LABEL =
  'SELECT il.issue_id FROM issue_labels il ' +
  'JOIN labels l ON l.id = il.label_id WHERE l.name = ?';

export function findIssue(db: Database, id: number): Issue | null {
  const row = db.prepare('SELECT * FROM issues WHERE id = ?').get(id);
  return (row as Issue | undefined) ?? null;
}

export function issueExists(db: Database, id: number): boolean {
  return db.prepare('SELECT id FROM issues WHERE id = ?').get(id) !== undefined;
}

// Most recently updated first, as every list in Shoal shows them.
export function listIssues(db: Database, filter: ListFilter): Issue[] {
  const { statuses, label = null, priority = null, assignee = null } = filter;
  const marks = statuses.map(() => '?').join(', ');
  const onLabel = label === null ? '' : `AND id IN (${ON_LABEL}) `;
  const onPriority = priority === null ? '' : 'AND priority = ? ';
  const onAssignee = assignee === null ? '' : 'AND assignee = ? ';
  return db
    .prepare(
      `SELECT * FROM issues WHERE status IN (${marks}) ${onLabel}` +
        onPriority +
        onAssignee +
        'ORDER BY updated_at DESC, id DESC LIMIT ? OFFSET ?',
    )
    .all(
      ...statuses,
      ...(label === null ? [] : [label]),
      ...(priority === null ? [] : [priority]),
      ...(assignee === null ? [] : [assignee]),
      filter.limit,
      filter.offset ?? 0,
    ) as Issue[];
}

// Returns the new issue's id. updated_at starts equal to created_at.
export function insertIssue(db: Database, row: NewIssueRow): number {
  const info = db
    .prepare(
      'INSERT INTO issues (title, body, status, priority, due_date, ' +
        'created_at, updated_at, closed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    )
    .run(
      row.title,
      row.body,
      row.status,
      row.priority,
      row.due_date,
      row.created_at,
      row.created_at,
      row.closed_at,
    );
  return Number(info.lastInsertRowid);
}

export function updateIssue(db: Database, id: number, change: IssueChange): void {
  db.prepare(
    'UPDATE issues SET title = ?, body = ?, status = ?, priority = ?, ' +
      'due_date = ?, closed_at = ?, updated_at = ? WHERE id = ?',
  ).run(
    change.title,
    change.body,
    change.status,
    change.priority,
    change.due_date,
    change.closed_at,
    change.updated_at,
    id,
  );
}

export function setIssueStatus(
  db: Database,
  id: number,
  moved: { status: Status; closed_at: string | null },
  updatedAt: string,
): void {
  db.prepare(
    'UPDATE issues SET status = ?, closed_at = ?, updated_at = ? WHERE id = ?',
  ).run(moved.status, moved.closed_at, updatedAt, id);
}

// Sets or clears (null) the assignee, and marks the issue as changed.
export function setAssignee(
  db: Database,
  id: number,
  assignee: string | null,
  updatedAt: string,
): void {
  db.prepare('UPDATE issues SET assignee = ?, updated_at = ? WHERE id = ?').run(
    assignee,
    updatedAt,
    id,
  );
}

// Marks an issue as changed, after a comment or a label. `id` is passed
// to SQLite as given (see addComment in comments.ts).
export function touchIssue(
  db: Database,
  id: number | string,
  updatedAt: string,
): void {
  db.prepare('UPDATE issues SET updated_at = ? WHERE id = ?').run(updatedAt, id);
}

// Comments and label links go with the issue (ON DELETE CASCADE).
export function deleteIssue(db: Database, id: number): void {
  db.prepare('DELETE FROM issues WHERE id = ?').run(id);
}

export function countIssues(db: Database): number {
  const row = db.prepare('SELECT COUNT(*) AS n FROM issues').get() as { n: number };
  return row.n;
}

// One issue from a seed file, already checked, with its comments.
export interface SeedRow {
  title: string;
  body: string;
  status: Status;
  due_date: string | null;
  created_at: string;
  updated_at: string;
  closed_at: string | null;
  comments: { author: string; body: string; created_at: string }[];
}

// Loads seed issues in one transaction, keeping their timestamps; ids are
// assigned in order. With `reset`, every issue, comment and label goes
// first and the id counters start again at 1. Returns the comment count.
export function loadSeed(db: Database, rows: SeedRow[], reset: boolean): number {
  let comments = 0;
  db.transaction(() => {
    if (reset) {
      db.exec('DELETE FROM issue_labels');
      db.exec('DELETE FROM labels');
      db.exec('DELETE FROM comments');
      db.exec('DELETE FROM issues');
      db.exec(
        'DELETE FROM sqlite_sequence WHERE name IN ' +
          "('issues', 'comments', 'labels')",
      );
    }
    const addIssue = db.prepare(
      'INSERT INTO issues ' +
        '(title, body, status, due_date, created_at, updated_at, closed_at) ' +
        'VALUES (?, ?, ?, ?, ?, ?, ?)',
    );
    const addComment = db.prepare(
      'INSERT INTO comments (issue_id, author, body, created_at) ' +
        'VALUES (?, ?, ?, ?)',
    );
    for (const row of rows) {
      const info = addIssue.run(
        row.title,
        row.body,
        row.status,
        row.due_date,
        row.created_at,
        row.updated_at,
        row.closed_at,
      );
      for (const cm of row.comments) {
        addComment.run(info.lastInsertRowid, cm.author, cm.body, cm.created_at);
        comments += 1;
      }
    }
  })();
  return comments;
}
