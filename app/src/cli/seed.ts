import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT } from '../config.ts';
import { todayUtc } from '../dates.ts';
import type { Database } from '../db.ts';
import { countIssues, loadSeed } from '../repo/issues.ts';
import type { SeedRow } from '../repo/issues.ts';
import { validateNewIssue } from '../validate.ts';
import { CliError } from './args.ts';

export interface SeedComment {
  author: string;
  body: string;
  created_at: string;
}

export interface SeedIssue {
  title: string;
  body?: string;
  status?: string;
  due_date?: string | null;
  created_at: string;
  updated_at: string;
  closed_at?: string | null;
  comments?: SeedComment[];
}

export interface SeedOptions {
  file?: string | undefined;
  reset?: boolean;
  now?: () => Date;
  // Today for the fixtures' relative dates (SHOAL_TZ_OFFSET); default UTC.
  today?: string;
}

export interface SeedCounts {
  issues: number;
  comments: number;
}

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

export function defaultSeedFile(): string {
  return join(REPO_ROOT, 'fixtures', 'issues.json');
}

function readIssues(file: string): SeedIssue[] {
  if (!existsSync(file)) throw new CliError(`seed file not found: ${file}`);
  let data: { issues?: unknown };
  try {
    data = JSON.parse(readFileSync(file, 'utf8'));
  } catch (err) {
    const why = err instanceof Error ? err.message : String(err);
    throw new CliError(`cannot read ${file}: ${why}`);
  }
  if (!data || !Array.isArray(data.issues)) {
    throw new CliError(`${file} has no "issues" list`);
  }
  return data.issues as SeedIssue[];
}

function problem(issue: SeedIssue, today: string): string | null {
  const checked = validateNewIssue(issue, today);
  if (!checked.ok) return checked.error;
  const stamps = [issue.created_at, issue.updated_at];
  if (!stamps.every((s) => typeof s === 'string' && ISO.test(s))) {
    return 'created_at and updated_at must be ISO timestamps';
  }
  if (issue.updated_at < issue.created_at) {
    return 'updated_at is before created_at';
  }
  const closed = checked.value.status === 'closed';
  if (closed !== (typeof issue.closed_at === 'string')) {
    return 'closed_at must be set exactly when status is closed';
  }
  for (const cm of issue.comments ?? []) {
    if (!cm.author?.trim() || !cm.body?.trim() || !ISO.test(cm.created_at)) {
      return 'every comment needs an author, a body and a created_at';
    }
  }
  return null;
}

// Loads issues and comments from a JSON file in one transaction. Fixture
// timestamps are kept; ids are assigned in file order.
export function seedFromFile(
  db: Database,
  { file, reset = false, now = () => new Date(), today: given }: SeedOptions = {},
): SeedCounts {
  const issues = readIssues(file ?? defaultSeedFile());
  const today = given ?? todayUtc(now());
  issues.forEach((issue, index) => {
    const why = problem(issue, today);
    if (why) throw new CliError(`invalid issue at index ${index}: ${why}`);
  });

  const existing = countIssues(db);
  if (existing > 0 && !reset) {
    throw new CliError(
      `database already has ${existing} issues; use --reset to replace them`,
    );
  }

  const rows: SeedRow[] = issues.map((issue) => {
    const v = validateNewIssue(issue, today);
    if (!v.ok) throw new CliError(v.error);
    return {
      title: v.value.title,
      body: v.value.body,
      status: v.value.status,
      due_date: v.value.due_date,
      created_at: issue.created_at,
      updated_at: issue.updated_at,
      closed_at: issue.closed_at ?? null,
      comments: issue.comments ?? [],
    };
  });
  const comments = loadSeed(db, rows, reset);
  return { issues: issues.length, comments };
}
