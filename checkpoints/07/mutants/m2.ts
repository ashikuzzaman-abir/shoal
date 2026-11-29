// Mutant M2: the status filter is ignored. The real searchIssues always
// gets every status, whatever the caller asked for.
import type { Database } from '../../../app/src/db.ts';
import { STATUSES } from '../../../app/src/types.ts';
import type { Issue } from '../../../app/src/types.ts';
import { realSearch } from './real.ts';
import type { SearchOptions } from './real.ts';

// @ts-ignore -- re-exports whatever else the reader's module exports
export * from '../../../app/src/search.ts';

export function searchIssues(db: Database, options: SearchOptions): Issue[] {
  return realSearch(db, { ...options, statuses: [...STATUSES] });
}
