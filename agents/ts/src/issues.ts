// Reads one issue from fixtures/issues.json. Issue N is the Nth entry,
// the id `shoal seed` gives it. No database, no network.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Issue } from './types.ts';

export class IssueNotFound extends Error {}

interface Fixture {
  title: string;
  body: string;
  status: string;
  comments?: Array<{ author: string; body: string }>;
}

export function loadIssue(root: string, id: number): Issue {
  const file = join(root, 'fixtures', 'issues.json');
  const data = JSON.parse(readFileSync(file, 'utf8')) as { issues: Fixture[] };
  const row = Number.isInteger(id) ? data.issues[id - 1] : undefined;
  if (row === undefined) {
    throw new IssueNotFound(`no issue ${id} (1 to ${data.issues.length})`);
  }
  return {
    id,
    title: row.title,
    body: row.body,
    status: row.status,
    comments: (row.comments ?? []).map((c) => ({
      author: c.author,
      body: c.body,
    })),
  };
}
