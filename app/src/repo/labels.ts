// The labels and issue_labels tables. Names reach these functions already
// normalised by normaliseLabel in app/src/labels.ts.
import type { Database } from '../db.ts';
import { groupLabels } from '../labels.ts';
import { touchIssue } from './issues.ts';

export interface LabelTotal {
  name: string;
  issue_count: number;
}

// One issue's label names, in name order.
export function labelsOf(db: Database, issueId: number): string[] {
  const rows = db
    .prepare(
      'SELECT l.name FROM labels l ' +
        'JOIN issue_labels il ON il.label_id = l.id ' +
        'WHERE il.issue_id = ? ORDER BY l.name',
    )
    .all(issueId) as { name: string }[];
  return rows.map((r) => r.name);
}

// The label names of many issues from one query, per issue id. An issue
// without labels is left out of the map.
export function labelsFor(
  db: Database,
  ids: readonly number[],
): Map<number, string[]> {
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

export function hasLabel(db: Database, issueId: number, name: string): boolean {
  const row = db
    .prepare(
      'SELECT 1 FROM issue_labels il JOIN labels l ON l.id = il.label_id ' +
        'WHERE il.issue_id = ? AND l.name = ?',
    )
    .get(issueId, name);
  return row !== undefined;
}

export function labelCount(db: Database, issueId: number): number {
  const row = db
    .prepare('SELECT COUNT(*) AS n FROM issue_labels WHERE issue_id = ?')
    .get(issueId) as { n: number };
  return row.n;
}

// Attaches a label, creating it on first use, and marks the issue as
// updated, in one transaction. The caller checks hasLabel and the limit.
export function attachLabel(
  db: Database,
  issueId: number,
  name: string,
  iso: string,
): void {
  db.transaction(() => {
    db.prepare('INSERT OR IGNORE INTO labels (name, created_at) VALUES (?, ?)').run(
      name,
      iso,
    );
    const label = db.prepare('SELECT id FROM labels WHERE name = ?').get(name) as {
      id: number;
    };
    db.prepare(
      'INSERT INTO issue_labels (issue_id, label_id, created_at) VALUES (?, ?, ?)',
    ).run(issueId, label.id, iso);
    touchIssue(db, issueId, iso);
  })();
}

// Detaches a label and marks the issue as updated, in one transaction.
// Returns false, changing nothing, when the issue did not have it.
export function detachLabel(
  db: Database,
  issueId: number,
  name: string,
  iso: string,
): boolean {
  return db.transaction(() => {
    const info = db
      .prepare(
        'DELETE FROM issue_labels WHERE issue_id = ? AND label_id IN ' +
          '(SELECT id FROM labels WHERE name = ?)',
      )
      .run(issueId, name);
    if (info.changes === 0) return false;
    touchIssue(db, issueId, iso);
    return true;
  })();
}

// Every label with the number of issues that carry it, in name order.
export function labelTotals(db: Database): LabelTotal[] {
  return db
    .prepare(
      'SELECT l.name AS name, COUNT(il.issue_id) AS issue_count ' +
        'FROM labels l LEFT JOIN issue_labels il ON il.label_id = l.id ' +
        'GROUP BY l.id ORDER BY l.name',
    )
    .all() as LabelTotal[];
}
