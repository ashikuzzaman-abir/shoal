// The comments table.
import type { Database } from '../db.ts';
import type { Comment } from '../types.ts';
import { touchIssue } from './issues.ts';

// Oldest first.
export function commentsOf(db: Database, issueId: number): Comment[] {
  return db
    .prepare('SELECT * FROM comments WHERE issue_id = ? ORDER BY id')
    .all(issueId) as Comment[];
}

export function findComment(db: Database, id: number | bigint): Comment | null {
  const row = db.prepare('SELECT * FROM comments WHERE id = ?').get(id);
  return (row as Comment | undefined) ?? null;
}

export interface NewComment {
  // The API route passes the id from the URL as it came, and the author
  // and body unchecked (BACKLOG.md, SH-014). The database's constraints
  // are what refuse a bad one, so the values go to SQLite unchanged.
  issueId: number | string;
  author: string;
  body: string;
  createdAt: string;
}

// Adds a comment and marks its issue as updated. Returns the new id.
export function addComment(db: Database, comment: NewComment): number {
  const info = db
    .prepare(
      'INSERT INTO comments (issue_id, author, body, created_at) ' +
        'VALUES (?, ?, ?, ?)',
    )
    .run(comment.issueId, comment.author, comment.body, comment.createdAt);
  touchIssue(db, comment.issueId, comment.createdAt);
  return Number(info.lastInsertRowid);
}

// The number of comments on each of `ids`, from one grouped query. An
// issue with no comments is left out of the map; read it as 0.
export function commentCounts(
  db: Database,
  ids: readonly number[],
): Map<number, number> {
  if (ids.length === 0) return new Map();
  const marks = ids.map(() => '?').join(', ');
  const rows = db
    .prepare(
      'SELECT issue_id, COUNT(*) AS n FROM comments ' +
        `WHERE issue_id IN (${marks}) GROUP BY issue_id`,
    )
    .all(...ids) as { issue_id: number; n: number }[];
  return new Map(rows.map((r) => [r.issue_id, r.n]));
}
