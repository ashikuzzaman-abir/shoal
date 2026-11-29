// Mutant M3: only the first word counts. The real searchIssues gets the
// first run of letters and digits of the query, and nothing else.
import type { Database } from '../../../app/src/db.ts';
import type { Issue } from '../../../app/src/types.ts';
import { realSearch } from './real.ts';
import type { SearchOptions } from './real.ts';

// @ts-ignore -- re-exports whatever else the reader's module exports
export * from '../../../app/src/search.ts';

export function searchIssues(db: Database, options: SearchOptions): Issue[] {
  const first = /[\p{L}\p{N}]+/u.exec(options.q);
  return realSearch(db, first ? { ...options, q: first[0] } : options);
}
