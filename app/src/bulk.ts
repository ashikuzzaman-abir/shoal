// Bulk import and bulk labelling (POST /api/issues/import and
// POST /api/issues/bulk-label). Each takes a list of items and works on
// them together: the progress callback is awaited first, then each item is
// checked and written with no await in between, so no other item can change
// what the check saw. The callback lets a caller report how far a long batch
// has got; by default it only yields to the event loop, so one large batch
// does not hold up other requests. Results come back in the order of the
// items, one per item.
import type { Database } from './db.ts';
import { todayUtc } from './dates.ts';
import { LabelError, MAX_LABELS, normaliseLabel } from './labels.ts';
import { DEFAULT_PRIORITY } from './priority.ts';
import { insertIssue, issueExists } from './repo/issues.ts';
import type { NewIssueRow } from './repo/issues.ts';
import { attachLabel, hasLabel, labelCount } from './repo/labels.ts';
import { validateNewIssue } from './validate.ts';
import type { NewIssue } from './validate.ts';

// The most items one request may carry.
export const MAX_ITEMS = 100;

export type Progress = (index: number) => void | Promise<void>;

export interface BulkOptions {
  now?: () => Date;
  // Today for relative due dates (SHOAL_TZ_OFFSET); default the UTC day.
  today?: () => string;
  progress?: Progress;
}

export type ImportStatus = 'created' | 'skipped' | 'invalid';
export type LabelStatus =
  'added' | 'unchanged' | 'rejected' | 'not_found' | 'invalid';

export interface ImportResult {
  index: number;
  status: ImportStatus;
  id?: number;
  error?: string;
}

export interface LabelResult {
  index: number;
  status: LabelStatus;
  error?: string;
}

const nextTurn: Progress = () => new Promise((resolve) => setImmediate(resolve));

// --- import ---------------------------------------------------------------

interface ImportRun {
  db: Database;
  iso: string;
  today: string;
  seen: Set<string>;
  progress: Progress;
}

// Two titles are the same when they match after trimming, ignoring case.
function titleKey(title: string): string {
  return title.trim().toLowerCase();
}

// The row for a checked item, stamped with the batch's time.
function issueRow(v: NewIssue, iso: string): NewIssueRow {
  return {
    title: v.title,
    body: v.body,
    status: v.status,
    priority: v.priority ?? DEFAULT_PRIORITY,
    due_date: v.due_date,
    created_at: iso,
    closed_at: v.status === 'closed' ? iso : null,
  };
}

async function importOne(
  run: ImportRun,
  item: unknown,
  index: number,
): Promise<ImportResult> {
  const checked = validateNewIssue(item, run.today);
  if (!checked.ok) return { index, status: 'invalid', error: checked.error };
  const key = titleKey(checked.value.title);
  await run.progress(index);
  if (run.seen.has(key)) {
    return { index, status: 'skipped', error: 'the batch already has this title' };
  }
  run.seen.add(key);
  const id = insertIssue(run.db, issueRow(checked.value, run.iso));
  return { index, status: 'created', id };
}

// Creates one issue per item, skipping an item whose title an earlier item
// in the same batch already has.
export async function importIssues(
  db: Database,
  items: readonly unknown[],
  { now = () => new Date(), today, progress = nextTurn }: BulkOptions = {},
): Promise<{ results: ImportResult[]; created: number }> {
  const stamp = now();
  const run: ImportRun = {
    db,
    iso: stamp.toISOString(),
    today: today ? today() : todayUtc(stamp),
    seen: new Set(),
    progress,
  };
  const results = await Promise.all(items.map((item, i) => importOne(run, item, i)));
  return { results, created: results.filter((r) => r.status === 'created').length };
}

// --- labels ---------------------------------------------------------------

interface LabelRun {
  db: Database;
  iso: string;
  progress: Progress;
}

type LabelItem =
  { ok: true; issue: number; label: string } | { ok: false; error: string };

function readLabelItem(item: unknown): LabelItem {
  if (item === null || typeof item !== 'object' || Array.isArray(item)) {
    return { ok: false, error: 'each item must be a JSON object' };
  }
  const { issue, label } = item as { issue?: unknown; label?: unknown };
  if (typeof issue !== 'number' || !Number.isInteger(issue) || issue < 1) {
    return { ok: false, error: 'issue must be a positive whole number' };
  }
  if (typeof label !== 'string' || label.trim() === '') {
    return { ok: false, error: 'label is required' };
  }
  try {
    return { ok: true, issue, label: normaliseLabel(label) };
  } catch (err) {
    if (err instanceof LabelError) return { ok: false, error: err.message };
    throw err;
  }
}

async function labelOne(
  run: LabelRun,
  item: unknown,
  index: number,
): Promise<LabelResult> {
  const parsed = readLabelItem(item);
  if (!parsed.ok) return { index, status: 'invalid', error: parsed.error };
  const { issue, label } = parsed;
  await run.progress(index);
  if (!issueExists(run.db, issue)) {
    return { index, status: 'not_found', error: `issue ${issue} not found` };
  }
  if (hasLabel(run.db, issue, label)) return { index, status: 'unchanged' };
  const count = labelCount(run.db, issue);
  if (count >= MAX_LABELS) {
    return {
      index,
      status: 'rejected',
      error: `issue ${issue} already has ${MAX_LABELS} labels`,
    };
  }
  attachLabel(run.db, issue, label, run.iso);
  return { index, status: 'added' };
}

// Attaches one label to one issue per item, within the ten-label limit.
export async function bulkLabel(
  db: Database,
  items: readonly unknown[],
  { now = () => new Date(), progress = nextTurn }: BulkOptions = {},
): Promise<{ results: LabelResult[]; added: number }> {
  const run: LabelRun = { db, iso: now().toISOString(), progress };
  const results = await Promise.all(items.map((item, i) => labelOne(run, item, i)));
  return { results, added: results.filter((r) => r.status === 'added').length };
}
