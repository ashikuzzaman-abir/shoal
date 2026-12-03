import { appendFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { userInfo } from 'node:os';
import { join } from 'node:path';
import type { Database } from '../db.ts';
import { migrate } from '../migrate.ts';
import { TzOffsetError, parseTzOffset, todayAt } from '../dates.ts';
import { applyStatus } from '../status.ts';
import { StatusFilterError, parseStatusFilter } from '../status-filter.ts';
import { LabelError, MAX_LABELS, normaliseLabel } from '../labels.ts';
import { AssigneeError, normaliseAssignee } from '../assignee.ts';
import { DEFAULT_PRIORITY, PriorityError, parsePriority } from '../priority.ts';
import type { Priority } from '../priority.ts';
import { addComment, commentsOf, findComment } from '../repo/comments.ts';
import {
  deleteIssue,
  findIssue as findById,
  insertIssue,
  listIssues,
  setAssignee,
  setIssueStatus,
  updateIssue,
} from '../repo/issues.ts';
import {
  attachLabel,
  detachLabel,
  hasLabel,
  labelTotals,
  labelsFor,
  labelsOf,
} from '../repo/labels.ts';
import {
  formatReminders,
  isCalendarDate,
  onlyOverdue,
  reminderFiles,
  sentSummary,
} from '../reminders.ts';
import { dueBy, recordSent } from '../repo/reminders.ts';
import { searchIssues } from '../search.ts';
import type { Issue, Status } from '../types.ts';
import { validateIssuePatch, validateNewIssue } from '../validate.ts';
import { changeEvent, emit } from '../webhooks/hooks.ts';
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
  // The fetch webhook delivery uses. Default: the global fetch.
  fetch?: (url: string, init: RequestInit) => Promise<Response>;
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

// An assignee from the command line; a bad one is a usage mistake.
function assigneeName(raw: string): string {
  try {
    return normaliseAssignee(raw);
  } catch (err) {
    if (err instanceof AssigneeError) throw new UsageError(err.message);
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

// Today with SHOAL_TZ_OFFSET applied; a bad offset exits 1.
function today(ctx: Ctx, stamp: Date = ctx.io.now()): string {
  try {
    return todayAt(stamp, parseTzOffset(ctx.io.env.SHOAL_TZ_OFFSET));
  } catch (err) {
    if (err instanceof TzOffsetError) throw new CliError(err.message);
    throw err;
  }
}

function findIssue(ctx: Ctx, raw: string): Issue {
  const id = parseIssueId(raw);
  const issue = findById(ctx.db, id);
  if (!issue) throw new CliError(`issue ${id} not found`);
  return issue;
}

interface ListFilters {
  statuses: Status[];
  limit: number;
  only: string | null;
  priority: Priority | null;
  assignee: string | null;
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
  const priority = rawPriority === undefined ? null : priorityValue(rawPriority);
  const rawAssignee = str(ctx.values.assignee);
  const assignee = rawAssignee === undefined ? null : assigneeName(rawAssignee);
  return { statuses, limit: Number(rawLimit), only, priority, assignee };
}

// Prints issues as list does: the table, or JSON with their labels.
function printIssues(ctx: Ctx, issues: Issue[]): void {
  if (ctx.values.json) {
    const names = labelsFor(
      ctx.db,
      issues.map((i) => i.id),
    );
    const items = issues.map((i) => ({ ...i, labels: names.get(i.id) ?? [] }));
    return json(ctx, { issues: items, count: items.length });
  }
  out(ctx, issues.length === 0 ? 'No issues match.' : formatList(issues));
}

export function list(ctx: Ctx): void {
  const { statuses, limit, only, priority, assignee } = listFilters(ctx);
  printIssues(
    ctx,
    listIssues(ctx.db, { statuses, label: only, priority, assignee, limit }),
  );
}

export function search(ctx: Ctx): void {
  const q = ctx.args.join(' ');
  if (q.trim() === '') throw new UsageError('search needs at least one word');
  const { statuses, limit, only, priority, assignee } = listFilters(ctx);
  printIssues(
    ctx,
    searchIssues(ctx.db, { q, statuses, label: only, priority, assignee, limit }),
  );
}

export function show(ctx: Ctx): void {
  const issue = findIssue(ctx, ctx.args[0] as string);
  const comments = commentsOf(ctx.db, issue.id);
  const labels = labelsOf(ctx.db, issue.id);
  if (ctx.values.json) return json(ctx, { ...issue, labels, comments });
  out(ctx, formatIssue(issue, comments, today(ctx), labels));
}

// An issue as the API returns it, labels included, for a webhook payload.
function withLabels(ctx: Ctx, id: number): Record<string, unknown> {
  return { ...findById(ctx.db, id), labels: labelsOf(ctx.db, id) };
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
    today(ctx, stamp),
  );
  if (!checked.ok) throw new UsageError(checked.error);
  const v = checked.value;
  const iso = stamp.toISOString();
  const id = ctx.db.transaction(() => {
    const id = insertIssue(ctx.db, {
      title: v.title,
      body: v.body,
      status: v.status,
      priority: v.priority ?? DEFAULT_PRIORITY,
      due_date: v.due_date,
      created_at: iso,
      closed_at: v.status === 'closed' ? iso : null,
    });
    emit(ctx.db, 'issue.created', { issue: withLabels(ctx, id) }, iso);
    return id;
  })();
  if (ctx.values.json) return json(ctx, findById(ctx.db, id));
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
  const checked = validateIssuePatch(patch, today(ctx, stamp));
  if (!checked.ok) throw new UsageError(checked.error);
  const next = { ...current, ...checked.value };
  const iso = stamp.toISOString();
  const moved = applyStatus(current, next.status, iso);
  ctx.db.transaction(() => {
    updateIssue(ctx.db, current.id, {
      title: next.title,
      body: next.body,
      status: moved.status,
      priority: next.priority,
      due_date: next.due_date,
      closed_at: moved.closed_at,
      updated_at: iso,
    });
    const event = changeEvent(current.status, moved.status);
    emit(ctx.db, event, { issue: withLabels(ctx, current.id) }, iso);
  })();
  out(ctx, `Updated issue #${current.id}.`);
}

function setStatus(ctx: Ctx, target: 'open' | 'closed'): void {
  const current = findIssue(ctx, ctx.args[0] as string);
  if (current.status === target) {
    return out(ctx, `Issue #${current.id} is already ${target}.`);
  }
  const iso = ctx.io.now().toISOString();
  const moved = applyStatus(current, target, iso);
  ctx.db.transaction(() => {
    setIssueStatus(ctx.db, current.id, moved, iso);
    const event = changeEvent(current.status, moved.status);
    emit(ctx.db, event, { issue: withLabels(ctx, current.id) }, iso);
  })();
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
  const created = ctx.io.now().toISOString();
  const id = ctx.db.transaction(() => {
    const id = addComment(ctx.db, {
      issueId: issue.id,
      author,
      body: text,
      createdAt: created,
    });
    emit(ctx.db, 'comment.created', { comment: findComment(ctx.db, id) }, created);
    return id;
  })();
  out(ctx, `Added comment #${id} to issue #${issue.id}.`);
}

function labelAdd(ctx: Ctx, args: string[]): void {
  if (args.length !== 2) {
    throw new UsageError('usage: shoal label add <id> <name>');
  }
  const id = parseIssueId(args[0] as string);
  const name = labelName(args[1] as string);
  const issue = findIssue(ctx, String(id));
  if (hasLabel(ctx.db, issue.id, name)) {
    return out(ctx, `Issue #${issue.id} already has label ${name}.`);
  }
  if (labelsOf(ctx.db, issue.id).length >= MAX_LABELS) {
    throw new CliError(`issue ${issue.id} already has ${MAX_LABELS} labels`);
  }
  attachLabel(ctx.db, issue.id, name, ctx.io.now().toISOString());
  out(ctx, `Added label ${name} to issue #${issue.id}.`);
}

function labelRemove(ctx: Ctx, args: string[]): void {
  if (args.length !== 2) {
    throw new UsageError('usage: shoal label remove <id> <name>');
  }
  const id = parseIssueId(args[0] as string);
  const name = labelName(args[1] as string);
  const issue = findIssue(ctx, String(id));
  const removed = detachLabel(ctx.db, issue.id, name, ctx.io.now().toISOString());
  if (!removed) throw new CliError(`issue ${issue.id} has no label ${name}`);
  out(ctx, `Removed label ${name} from issue #${issue.id}.`);
}

function labelList(ctx: Ctx, args: string[]): void {
  if (args.length > 1) throw new UsageError('usage: shoal label list [<id>]');
  if (args.length === 1) {
    const issue = findIssue(ctx, args[0] as string);
    const names = labelsOf(ctx.db, issue.id);
    if (ctx.values.json) return json(ctx, { labels: names });
    if (names.length === 0) {
      return out(ctx, `Issue #${issue.id} has no labels.`);
    }
    return out(ctx, names.join('\n'));
  }
  const labels = labelTotals(ctx.db);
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
  throw new UsageError(`unknown label command: ${sub} (use add, remove or list)`);
}

export function assign(ctx: Ctx): void {
  const id = parseIssueId(ctx.args[0] as string);
  const name = assigneeName(ctx.args[1] as string);
  const issue = findIssue(ctx, String(id));
  if (issue.assignee === name) {
    return out(ctx, `Issue #${issue.id} is already assigned to ${name}.`);
  }
  setAssignee(ctx.db, issue.id, name, ctx.io.now().toISOString());
  out(ctx, `Assigned issue #${issue.id} to ${name}.`);
}

export function unassign(ctx: Ctx): void {
  const issue = findIssue(ctx, ctx.args[0] as string);
  if (issue.assignee === null) {
    return out(ctx, `Issue #${issue.id} has no assignee.`);
  }
  setAssignee(ctx.db, issue.id, null, ctx.io.now().toISOString());
  out(ctx, `Unassigned issue #${issue.id}.`);
}

export function remove(ctx: Ctx): void {
  if (!ctx.values.yes) throw new UsageError('refusing to delete without --yes');
  const issue = findIssue(ctx, ctx.args[0] as string);
  deleteIssue(ctx.db, issue.id);
  out(ctx, `Deleted issue #${issue.id}.`);
}

export function reminders(ctx: Ctx): void {
  const [sub] = ctx.args;
  if (sub !== undefined && sub !== 'send') {
    throw new UsageError(`unknown reminders command: ${sub} (use send)`);
  }
  const outbox = str(ctx.values.outbox);
  if (sub === 'send' && outbox === undefined) {
    throw new UsageError('reminders send needs --outbox DIR');
  }
  if (sub === undefined && outbox !== undefined) {
    throw new UsageError('--outbox is only for reminders send');
  }
  const rawDate = str(ctx.values.date);
  if (rawDate !== undefined && !isCalendarDate(rawDate)) {
    throw new UsageError(`invalid date: ${rawDate}`);
  }
  const day = rawDate ?? today(ctx);
  const listed = dueBy(ctx.db, day);
  const due = ctx.values.overdue ? onlyOverdue(listed, day) : listed;
  if (outbox === undefined) {
    if (ctx.values.json)
      return json(ctx, { date: day, reminders: due, count: due.length });
    return out(ctx, formatReminders(due, day));
  }
  const unsent = due.filter((r) => !r.sent);
  if (unsent.length === 0) return out(ctx, `No reminders to send for ${day}.`);
  const files = reminderFiles(unsent, day);
  mkdirSync(outbox, { recursive: true });
  for (const f of files) {
    const path = join(outbox, f.file);
    // A later run on the same day appends its message after a blank line.
    if (existsSync(path)) appendFileSync(path, `\n${f.text}`, 'utf8');
    else writeFileSync(path, f.text, 'utf8');
  }
  recordSent(
    ctx.db,
    unsent.map((r) => r.id),
    day,
    ctx.io.now().toISOString(),
  );
  out(ctx, sentSummary(files.length, unsent.length, outbox));
}

export function seed(ctx: Ctx): void {
  const counts = seedFromFile(ctx.db, {
    file: str(ctx.values.file),
    reset: Boolean(ctx.values.reset),
    now: ctx.io.now,
    today: today(ctx),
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
