import { userInfo } from 'node:os';
import type { Database } from '../db.ts';
import { migrate } from '../migrate.ts';
import { todayUtc } from '../dates.ts';
import { applyStatus } from '../status.ts';
import { StatusFilterError, parseStatusFilter } from '../status-filter.ts';
import { LabelError, MAX_LABELS, groupLabels, normaliseLabel } from '../labels.ts';
import { DEFAULT_PRIORITY, PriorityError, parsePriority } from '../priority.ts';
import type { Priority } from '../priority.ts';
import { searchIssues } from '../search.ts';
import type { Comment, Issue, Status } from '../types.ts';
import { validateIssuePatch, validateNewIssue } from '../validate.ts';
import { CliError, UsageError, parseIssueId } from './args.ts';
import type { Values } from './args.ts';
import { formatIssue, formatList } from './format.ts';
import { seedFromFile } from './seed.ts';

export interface CliIO {
  stdout: (s: string) => void;
  stderr: (s: string) => void;
  env: Record<string, string | undefined>;
  now: () => Date;
  db?: Database;
}

export interface Ctx {
  db: Database;
  io: CliIO;
  values: Values;
  args: string[];
  dbLabel: string;
}

function str(value: string | boolean | undefined): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function out(ctx: Ctx, text: string): void {
  ctx.io.stdout(text + '\n');
}

function json(ctx: Ctx, data: unknown): void {
  out(ctx, JSON.stringify(data, null, 2));
}

// A priority from the command line; a bad one is a usage mistake.
function priorityValue(raw: string): Priority {
  try {
    return parsePriority(raw);
  } catch (err) {
    if (err instanceof PriorityError) throw new UsageError(err.message);
    throw err;
  }
}

// A label name from the command line; a bad one is a usage mistake.
function labelName(raw: string): string {
  try {
    return normaliseLabel(raw);
  } catch (err) {
    if (err instanceof LabelError) throw new UsageError(err.message);
    throw err;
  }
}

function labelsOf(ctx: Ctx, id: number): string[] {
  const rows = ctx.db
    .prepare(
      'SELECT l.name FROM labels l ' +
        'JOIN issue_labels il ON il.label_id = l.id ' +
        'WHERE il.issue_id = ? ORDER BY l.name',
    )
    .all(id) as { name: string }[];
  return rows.map((r) => r.name);
}

function findIssue(ctx: Ctx, raw: string): Issue {
  const id = parseIssueId(raw);
  const row = ctx.db.prepare('SELECT * FROM issues WHERE id = ?').get(id);
  if (!row) throw new CliError(`issue ${id} not found`);
  return row as Issue;
}

interface ListFilters {
  statuses: Status[];
  limit: number;
  only: string | null;
  priority: Priority | null;
}

// The filters list and search share, with the same usage mistakes.
function listFilters(ctx: Ctx): ListFilters {
  let statuses;
  try {
    statuses = parseStatusFilter(str(ctx.values.status));
  } catch (err) {
    if (err instanceof StatusFilterError) throw new UsageError(err.message);
    throw err;
  }
  const rawLimit = str(ctx.values.limit) ?? '50';
  if (!/^\d{1,3}$/.test(rawLimit) || Number(rawLimit) < 1) {
    throw new UsageError('--limit must be a positive whole number');
  }
  const rawLabel = str(ctx.values.label);
  const only = rawLabel === undefined ? null : labelName(rawLabel);
  const rawPriority = str(ctx.values.priority);
  const priority =
    rawPriority === undefined ? null : priorityValue(rawPriority);
  return { statuses, limit: Number(rawLimit), only, priority };
}

// Prints issues as list does: the table, or JSON with their labels.
function printIssues(ctx: Ctx, issues: Issue[]): void {
  if (ctx.values.json) {
    const ids = issues.map((i) => i.id);
    const marksIds = ids.map(() => '?').join(', ');
    const rows =
      ids.length === 0
        ? []
        : (ctx.db
            .prepare(
              'SELECT il.issue_id AS issue_id, l.name AS name ' +
                'FROM issue_labels il JOIN labels l ON l.id = il.label_id ' +
                `WHERE il.issue_id IN (${marksIds}) ORDER BY l.name`,
            )
            .all(...ids) as { issue_id: number; name: string }[]);
    const names = groupLabels(rows);
    const items = issues.map((i) => ({ ...i, labels: names.get(i.id) ?? [] }));
    return json(ctx, { issues: items, count: items.length });
  }
  out(ctx, issues.length === 0 ? 'No issues match.' : formatList(issues));
}

export function list(ctx: Ctx): void {
  const { statuses, limit, only, priority } = listFilters(ctx);
  const marks = statuses.map(() => '?').join(', ');
  const onLabel =
    only === null
      ? ''
      : 'AND id IN (SELECT il.issue_id FROM issue_labels il ' +
        'JOIN labels l ON l.id = il.label_id WHERE l.name = ?) ';
  const onPriority = priority === null ? '' : 'AND priority = ? ';
  const issues = ctx.db
    .prepare(
      `SELECT * FROM issues WHERE status IN (${marks}) ${onLabel}` +
        onPriority +
        'ORDER BY updated_at DESC, id DESC LIMIT ?',
    )
    .all(
      ...statuses,
      ...(only === null ? [] : [only]),
      ...(priority === null ? [] : [priority]),
      limit,
    ) as Issue[];
  printIssues(ctx, issues);
}

export function search(ctx: Ctx): void {
  const q = ctx.args.join(' ');
  if (q.trim() === '') throw new UsageError('search needs at least one word');
  const { statuses, limit, only, priority } = listFilters(ctx);
  printIssues(
    ctx,
    searchIssues(ctx.db, { q, statuses, label: only, priority, limit }),
  );
}

export function show(ctx: Ctx): void {
  const issue = findIssue(ctx, ctx.args[0] as string);
  const comments = ctx.db
    .prepare('SELECT * FROM comments WHERE issue_id = ? ORDER BY id')
    .all(issue.id) as Comment[];
  const labels = labelsOf(ctx, issue.id);
  if (ctx.values.json) return json(ctx, { ...issue, labels, comments });
  out(ctx, formatIssue(issue, comments, todayUtc(ctx.io.now()), labels));
}

export function create(ctx: Ctx): void {
  const stamp = ctx.io.now();
  const checked = validateNewIssue(
    {
      title: ctx.args[0],
      body: str(ctx.values.body),
      status: str(ctx.values.status),
      due_date: str(ctx.values.due),
      priority: str(ctx.values.priority),
    },
    todayUtc(stamp),
  );
  if (!checked.ok) throw new UsageError(checked.error);
  const v = checked.value;
  const iso = stamp.toISOString();
  const closedAt = v.status === 'closed' ? iso : null;
  const info = ctx.db
    .prepare(
      'INSERT INTO issues (title, body, status, priority, due_date, ' +
        'created_at, updated_at, closed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    )
    .run(
      v.title,
      v.body,
      v.status,
      v.priority ?? DEFAULT_PRIORITY,
      v.due_date,
      iso,
      iso,
      closedAt,
    );
  const id = Number(info.lastInsertRowid);
  if (ctx.values.json) {
    const row = ctx.db.prepare('SELECT * FROM issues WHERE id = ?').get(id);
    return json(ctx, row);
  }
  out(ctx, `Created issue #${id}.`);
}

export function edit(ctx: Ctx): void {
  const current = findIssue(ctx, ctx.args[0] as string);
  const stamp = ctx.io.now();
  const patch = {
    title: str(ctx.values.title),
    body: str(ctx.values.body),
    status: str(ctx.values.status),
    due_date: str(ctx.values.due),
    priority: str(ctx.values.priority),
  };
  if (Object.values(patch).every((v) => v === undefined)) {
    throw new UsageError(
      'nothing to change; pass --title, --body, --due, --status or --priority',
    );
  }
  const checked = validateIssuePatch(patch, todayUtc(stamp));
  if (!checked.ok) throw new UsageError(checked.error);
  const next = { ...current, ...checked.value };
  const iso = stamp.toISOString();
  const moved = applyStatus(current, next.status, iso);
  ctx.db
    .prepare(
      'UPDATE issues SET title = ?, body = ?, status = ?, priority = ?, ' +
        'due_date = ?, closed_at = ?, updated_at = ? WHERE id = ?',
    )
    .run(
      next.title,
      next.body,
      moved.status,
      next.priority,
      next.due_date,
      moved.closed_at,
      iso,
      current.id,
    );
  out(ctx, `Updated issue #${current.id}.`);
}

function setStatus(ctx: Ctx, target: 'open' | 'closed'): void {
  const current = findIssue(ctx, ctx.args[0] as string);
  if (current.status === target) {
    return out(ctx, `Issue #${current.id} is already ${target}.`);
  }
  const iso = ctx.io.now().toISOString();
  const moved = applyStatus(current, target, iso);
  ctx.db
    .prepare(
      'UPDATE issues SET status = ?, closed_at = ?, updated_at = ? WHERE id = ?',
    )
    .run(moved.status, moved.closed_at, iso, current.id);
  const verb = target === 'closed' ? 'Closed' : 'Reopened';
  out(ctx, `${verb} issue #${current.id}.`);
}

export function close(ctx: Ctx): void {
  setStatus(ctx, 'closed');
}

export function reopen(ctx: Ctx): void {
  setStatus(ctx, 'open');
}

function osUser(): string | undefined {
  try {
    return userInfo().username || undefined;
  } catch {
    return undefined;
  }
}

export function comment(ctx: Ctx): void {
  const issue = findIssue(ctx, ctx.args[0] as string);
  const text = (ctx.args[1] ?? '').trim();
  if (text === '') throw new UsageError('comment text is required');
  const author =
    str(ctx.values.author)?.trim() ||
    ctx.io.env.SHOAL_USER ||
    osUser() ||
    'anonymous';
  const iso = ctx.io.now().toISOString();
  const info = ctx.db
    .prepare(
      'INSERT INTO comments (issue_id, author, body, created_at) ' +
        'VALUES (?, ?, ?, ?)',
    )
    .run(issue.id, author, text, iso);
  ctx.db
    .prepare('UPDATE issues SET updated_at = ? WHERE id = ?')
    .run(iso, issue.id);
  out(ctx, `Added comment #${info.lastInsertRowid} to issue #${issue.id}.`);
}

function labelAdd(ctx: Ctx, args: string[]): void {
  if (args.length !== 2) {
    throw new UsageError('usage: shoal label add <id> <name>');
  }
  const id = parseIssueId(args[0] as string);
  const name = labelName(args[1] as string);
  const issue = findIssue(ctx, String(id));
  const attached = ctx.db
    .prepare(
      'SELECT 1 FROM issue_labels il JOIN labels l ON l.id = il.label_id ' +
        'WHERE il.issue_id = ? AND l.name = ?',
    )
    .get(issue.id, name);
  if (attached) {
    return out(ctx, `Issue #${issue.id} already has label ${name}.`);
  }
  if (labelsOf(ctx, issue.id).length >= MAX_LABELS) {
    throw new CliError(`issue ${issue.id} already has ${MAX_LABELS} labels`);
  }
  const iso = ctx.io.now().toISOString();
  ctx.db.transaction(() => {
    ctx.db
      .prepare('INSERT OR IGNORE INTO labels (name, created_at) VALUES (?, ?)')
      .run(name, iso);
    const row = ctx.db
      .prepare('SELECT id FROM labels WHERE name = ?')
      .get(name) as { id: number };
    ctx.db
      .prepare(
        'INSERT INTO issue_labels (issue_id, label_id, created_at) ' +
          'VALUES (?, ?, ?)',
      )
      .run(issue.id, row.id, iso);
    ctx.db
      .prepare('UPDATE issues SET updated_at = ? WHERE id = ?')
      .run(iso, issue.id);
  })();
  out(ctx, `Added label ${name} to issue #${issue.id}.`);
}

function labelRemove(ctx: Ctx, args: string[]): void {
  if (args.length !== 2) {
    throw new UsageError('usage: shoal label remove <id> <name>');
  }
  const id = parseIssueId(args[0] as string);
  const name = labelName(args[1] as string);
  const issue = findIssue(ctx, String(id));
  const iso = ctx.io.now().toISOString();
  const removed = ctx.db.transaction(() => {
    const info = ctx.db
      .prepare(
        'DELETE FROM issue_labels WHERE issue_id = ? AND label_id IN ' +
          '(SELECT id FROM labels WHERE name = ?)',
      )
      .run(issue.id, name);
    if (info.changes === 0) return false;
    ctx.db
      .prepare('UPDATE issues SET updated_at = ? WHERE id = ?')
      .run(iso, issue.id);
    return true;
  })();
  if (!removed) throw new CliError(`issue ${issue.id} has no label ${name}`);
  out(ctx, `Removed label ${name} from issue #${issue.id}.`);
}

function labelList(ctx: Ctx, args: string[]): void {
  if (args.length > 1) throw new UsageError('usage: shoal label list [<id>]');
  if (args.length === 1) {
    const issue = findIssue(ctx, args[0] as string);
    const names = labelsOf(ctx, issue.id);
    if (ctx.values.json) return json(ctx, { labels: names });
    if (names.length === 0) {
      return out(ctx, `Issue #${issue.id} has no labels.`);
    }
    return out(ctx, names.join('\n'));
  }
  const labels = ctx.db
    .prepare(
      'SELECT l.name AS name, COUNT(il.issue_id) AS issue_count ' +
        'FROM labels l LEFT JOIN issue_labels il ON il.label_id = l.id ' +
        'GROUP BY l.id ORDER BY l.name',
    )
    .all() as { name: string; issue_count: number }[];
  if (ctx.values.json) return json(ctx, { labels, count: labels.length });
  if (labels.length === 0) return out(ctx, 'No labels yet.');
  const width = Math.max(5, ...labels.map((l) => l.name.length));
  const rows = labels.map((l) => `${l.name.padEnd(width)}  ${l.issue_count}`);
  out(ctx, [`${'LABEL'.padEnd(width)}  ISSUES`, ...rows].join('\n'));
}

export function label(ctx: Ctx): void {
  const [sub, ...rest] = ctx.args;
  if (sub === 'add') return labelAdd(ctx, rest);
  if (sub === 'remove') return labelRemove(ctx, rest);
  if (sub === 'list') return labelList(ctx, rest);
  throw new UsageError(
    `unknown label command: ${sub} (use add, remove or list)`,
  );
}

export function remove(ctx: Ctx): void {
  if (!ctx.values.yes) throw new UsageError('refusing to delete without --yes');
  const issue = findIssue(ctx, ctx.args[0] as string);
  ctx.db.prepare('DELETE FROM issues WHERE id = ?').run(issue.id);
  out(ctx, `Deleted issue #${issue.id}.`);
}

export function seed(ctx: Ctx): void {
  const counts = seedFromFile(ctx.db, {
    file: str(ctx.values.file),
    reset: Boolean(ctx.values.reset),
    now: ctx.io.now,
  });
  out(
    ctx,
    `Seeded ${counts.issues} issues and ${counts.comments} comments ` +
      `into ${ctx.dbLabel}.`,
  );
}

export function runMigrate(ctx: Ctx): void {
  const applied = migrate(ctx.db);
  if (applied.length === 0) return out(ctx, 'Database is up to date.');
  for (const m of applied) out(ctx, `Applied ${m.name}.`);
}
