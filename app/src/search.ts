// Full-text search over issue titles and bodies (docs/specs/search.md).
// The API, the CLI and the web list all search through searchIssues, so
// the query rules live here and nowhere else.
//
// The reader's query is never handed to SQLite as FTS5 syntax. It is cut
// into words (runs of letters and digits) and phrases (words between two
// double quotes), and each one is written back as a quoted FTS5 string, so
// no character the reader types can act as an operator. The SQL itself is
// in app/src/repo/search.ts.
import type { Database } from './db.ts';
import type { Priority } from './priority.ts';
import { matchIssues } from './repo/search.ts';
import type { Issue, Status } from './types.ts';

export interface SearchOptions {
  q: string;
  statuses: readonly Status[];
  label?: string | null;
  priority?: Priority | null;
  assignee?: string | null;
  limit?: number;
  offset?: number;
}

const WORD = /[\p{L}\p{N}]+/gu;

function wordsOf(text: string): string[] {
  return text.match(WORD) ?? [];
}

// The query as a list of terms: one word, or the words of one phrase. The
// quotes pair up from the left; an odd one out at the end is ignored.
export function parseQuery(q: string): string[][] {
  const parts = q.split('"');
  const terms: string[][] = [];
  parts.forEach((part, i) => {
    const quoted = i % 2 === 1 && i < parts.length - 1;
    const words = wordsOf(part);
    if (words.length === 0) return;
    if (quoted) terms.push(words);
    else for (const word of words) terms.push([word]);
  });
  return terms;
}

// The terms as an FTS5 query: each one a quoted string, which FTS5 reads
// as a phrase and never as an operator. Strings side by side are ANDed.
export function toMatchQuery(terms: string[][]): string {
  return terms.map((words) => `"${words.join(' ')}"`).join(' ');
}

export function searchIssues(db: Database, options: SearchOptions): Issue[] {
  const terms = parseQuery(options.q);
  if (terms.length === 0) return [];
  const match = toMatchQuery(terms);
  return matchIssues(db, {
    match,
    titleMatch: `{title} : (${match})`,
    statuses: options.statuses,
    label: options.label ?? null,
    priority: options.priority ?? null,
    assignee: options.assignee ?? null,
    limit: options.limit ?? 50,
    offset: options.offset ?? 0,
  });
}
