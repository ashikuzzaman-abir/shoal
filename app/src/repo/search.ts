// The full-text query behind searchIssues (app/src/search.ts), which
// turns the reader's words into the two FTS5 queries passed in here. Rows
// whose title matches every term come first, then bm25 order, then id.
import type { Database } from '../db.ts';
import type { Priority } from '../priority.ts';
import type { Issue, Status } from '../types.ts';
import { ON_LABEL } from './issues.ts';

export interface MatchQuery {
  // The terms as an FTS5 query, matched against title and body.
  match: string;
  // The same terms limited to the title column.
  titleMatch: string;
  statuses: readonly Status[];
  label: string | null;
  priority: Priority | null;
  assignee: string | null;
  limit: number;
  offset: number;
}

export function matchIssues(db: Database, query: MatchQuery): Issue[] {
  const { statuses, label, priority, assignee } = query;
  const marks = statuses.map(() => '?').join(', ');
  const onLabel = label === null ? '' : `AND issues.id IN (${ON_LABEL}) `;
  const onPriority = priority === null ? '' : 'AND issues.priority = ? ';
  const onAssignee = assignee === null ? '' : 'AND issues.assignee = ? ';
  const rows = db
    .prepare(
      'SELECT issues.*, issues.id IN (SELECT rowid FROM issues_fts ' +
        'WHERE issues_fts MATCH ?) AS in_title ' +
        'FROM issues_fts JOIN issues ON issues.id = issues_fts.rowid ' +
        `WHERE issues_fts MATCH ? AND issues.status IN (${marks}) ` +
        onLabel +
        onPriority +
        onAssignee +
        'ORDER BY in_title DESC, bm25(issues_fts), issues.id ' +
        'LIMIT ? OFFSET ?',
    )
    .all(
      query.titleMatch,
      query.match,
      ...statuses,
      ...(label === null ? [] : [label]),
      ...(priority === null ? [] : [priority]),
      ...(assignee === null ? [] : [assignee]),
      query.limit,
      query.offset,
    ) as (Issue & { in_title?: number })[];
  return rows.map(({ in_title: _, ...issue }) => issue);
}
