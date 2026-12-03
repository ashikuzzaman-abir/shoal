// find_duplicates: issues that may repeat another one. Candidates come from
// the Chapter 7 search (one search per distinctive title word); the order
// comes from word overlap. No model, no clock, no randomness: the same
// database and the same input always give the same answer.
import { findIssue } from '../../../../app/src/repo/issues.ts';
import { searchIssues } from '../../../../app/src/search.ts';
import { STATUSES } from '../../../../app/src/types.ts';
import type { Database } from '../../../../app/src/db.ts';
import type { Issue } from '../../../../app/src/types.ts';

export interface Candidate {
  id: number;
  title: string;
  score: number;
  why: string;
}

export const DEFAULT_LIMIT = 5;
export const MAX_LIMIT = 10;
const SEARCH_LIMIT = 25;
const MIN_WORD = 3;

const STOP = new Set(
  (
    'the and for with that this from have has not are was were but you ' +
    'your can will would should could there their when what which then ' +
    'than into over also only some any all more most other about after ' +
    'before been being does did how its one two our out own same such too ' +
    'very just like make made want need please still now new use used ' +
    'using get got let may might must shall via per'
  ).split(' '),
);

// Lower-case words of letters and digits, without short and common ones.
export function wordsOf(text: string): string[] {
  const all = text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  return all.filter((w) => w.length >= MIN_WORD && !STOP.has(w));
}

const bag = (issue: Issue) => new Set(wordsOf(`${issue.title} ${issue.body}`));

export function findDuplicates(
  db: Database,
  issue: Issue,
  limit: number = DEFAULT_LIMIT,
): Candidate[] {
  const mine = bag(issue);
  const ids = new Set<number>();
  for (const word of new Set(wordsOf(issue.title))) {
    const hits = searchIssues(db, {
      q: word,
      statuses: STATUSES,
      limit: SEARCH_LIMIT,
    });
    for (const hit of hits) if (hit.id !== issue.id) ids.add(hit.id);
  }
  const found: Candidate[] = [];
  for (const id of [...ids].sort((a, b) => a - b)) {
    const other = findIssue(db, id);
    if (other === null) continue;
    const theirs = bag(other);
    const shared = [...mine].filter((w) => theirs.has(w)).sort();
    if (shared.length === 0) continue;
    const union = new Set([...mine, ...theirs]).size;
    found.push({
      id,
      title: other.title,
      score: Math.round((shared.length / union) * 100) / 100,
      why: `shares: ${shared.slice(0, 5).join(', ')}`,
    });
  }
  found.sort((a, b) => b.score - a.score || a.id - b.id);
  return found.slice(0, limit);
}
