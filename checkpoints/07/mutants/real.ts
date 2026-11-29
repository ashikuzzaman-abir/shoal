// The one door from a mutant to the reader's real search module. The
// mutate config (../mutate.config.mjs) points every import of
// app/src/search.ts at a mutant, except an import made from this folder,
// so the mutants below reach the real searchIssues through this file.
//
// The imports carry @ts-ignore because app/src/search.ts does not exist at
// ch07-start, and npm run typecheck covers this folder. The cast leaves
// the reader free to type searchIssues however the spec allows.
import type { Database } from '../../../app/src/db.ts';
import type { Issue, Status } from '../../../app/src/types.ts';
// @ts-ignore -- written by the reader in Chapter 7
import * as realModule from '../../../app/src/search.ts';

export interface SearchOptions {
  q: string;
  statuses: readonly Status[];
  label?: string | null;
  priority?: string | null;
  limit?: number;
  offset?: number;
}

export type Search = (db: Database, options: SearchOptions) => Issue[];

export function realSearch(db: Database, options: SearchOptions): Issue[] {
  const search = (realModule as { searchIssues?: unknown }).searchIssues;
  if (typeof search !== 'function') {
    throw new Error('app/src/search.ts does not export searchIssues');
  }
  return (search as Search)(db, options);
}
