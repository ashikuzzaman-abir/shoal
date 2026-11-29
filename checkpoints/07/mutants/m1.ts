// Mutant M1: the body is ignored. Every body is blanked inside a savepoint,
// the real searchIssues runs, and the savepoint is rolled back, so only
// title matches come back. The rows keep their real bodies.
import type { Database } from '../../../app/src/db.ts';
import type { Issue } from '../../../app/src/types.ts';
import { realSearch } from './real.ts';
import type { SearchOptions } from './real.ts';

// @ts-ignore -- re-exports whatever else the reader's module exports
export * from '../../../app/src/search.ts';

export function searchIssues(db: Database, options: SearchOptions): Issue[] {
  const bodies = new Map(
    (db.prepare('SELECT id, body FROM issues').all() as Issue[]).map((r) => [
      r.id,
      r.body,
    ]),
  );
  db.exec('SAVEPOINT shoal_mutant_m1');
  let found: Issue[];
  try {
    db.prepare("UPDATE issues SET body = ''").run();
    found = realSearch(db, options);
  } finally {
    db.exec('ROLLBACK TO shoal_mutant_m1');
    db.exec('RELEASE shoal_mutant_m1');
  }
  return found.map((row) =>
    bodies.has(row.id) ? { ...row, body: bodies.get(row.id) as string } : row,
  );
}
