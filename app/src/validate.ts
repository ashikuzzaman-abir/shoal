import { DueDateError, parseDueDate } from './dates.ts';
import { BAD_PRIORITY, isPriority } from './priority.ts';
import type { Priority } from './priority.ts';
import { isStatus } from './types.ts';
import type { Status } from './types.ts';

export type Result<T> = { ok: true; value: T } | { ok: false; error: string };

export interface NewIssue {
  title: string;
  body: string;
  status: Status;
  due_date: string | null;
  // Left out when the input has none; the database default is normal.
  priority?: Priority;
}

export type IssuePatch = Partial<NewIssue>;

const MAX_TITLE = 200;
const MAX_BODY = 20_000;
const BAD_STATUS = 'status must be one of open, in_progress, closed';

type Fields = Record<string, unknown>;

function asObject(input: unknown): Fields | null {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return null;
  }
  return input as Fields;
}

function fail(error: string): { ok: false; error: string } {
  return { ok: false, error };
}

function checkTitle(raw: unknown): Result<string> {
  if (typeof raw !== 'string' || raw.trim() === '') {
    return fail('title is required');
  }
  const title = raw.trim();
  if (title.length > MAX_TITLE) {
    return fail(`title must be at most ${MAX_TITLE} characters`);
  }
  return { ok: true, value: title };
}

function checkBody(raw: unknown): Result<string> {
  if (typeof raw !== 'string') return fail('body must be a string');
  if (raw.length > MAX_BODY) {
    return fail(`body must be at most ${MAX_BODY} characters`);
  }
  return { ok: true, value: raw };
}

function checkStatus(raw: unknown): Result<Status> {
  if (typeof raw !== 'string' || !isStatus(raw)) return fail(BAD_STATUS);
  return { ok: true, value: raw };
}

function checkPriority(raw: unknown): Result<Priority> {
  if (!isPriority(raw)) return fail(BAD_PRIORITY);
  return { ok: true, value: raw };
}

function checkDue(raw: unknown, today: string): Result<string | null> {
  if (raw === null) return { ok: true, value: null };
  if (typeof raw !== 'string') return fail('due_date must be a string or null');
  try {
    return { ok: true, value: parseDueDate(raw, today) };
  } catch (err) {
    if (err instanceof DueDateError) return fail(err.message);
    throw err;
  }
}

// Reads the optional fields shared by create and patch.
function readOptional(fields: Fields, today: string): Result<IssuePatch> {
  const out: IssuePatch = {};
  if (fields.body !== undefined) {
    const r = checkBody(fields.body);
    if (!r.ok) return r;
    out.body = r.value;
  }
  if (fields.status !== undefined) {
    const r = checkStatus(fields.status);
    if (!r.ok) return r;
    out.status = r.value;
  }
  if (fields.due_date !== undefined) {
    const r = checkDue(fields.due_date, today);
    if (!r.ok) return r;
    out.due_date = r.value;
  }
  if (fields.priority !== undefined) {
    const r = checkPriority(fields.priority);
    if (!r.ok) return r;
    out.priority = r.value;
  }
  return { ok: true, value: out };
}

export function validateNewIssue(input: unknown, today: string): Result<NewIssue> {
  const fields = asObject(input);
  if (!fields) return fail('request body must be a JSON object');
  const title = checkTitle(fields.title);
  if (!title.ok) return title;
  const rest = readOptional(fields, today);
  if (!rest.ok) return rest;
  return {
    ok: true,
    value: {
      title: title.value,
      body: rest.value.body ?? '',
      status: rest.value.status ?? 'open',
      due_date: rest.value.due_date ?? null,
      ...(rest.value.priority === undefined
        ? {}
        : { priority: rest.value.priority }),
    },
  };
}

export function validateIssuePatch(
  input: unknown,
  today: string,
): Result<IssuePatch> {
  const fields = asObject(input);
  if (!fields) return fail('request body must be a JSON object');
  const rest = readOptional(fields, today);
  if (!rest.ok) return rest;
  if (fields.title === undefined) return rest;
  const title = checkTitle(fields.title);
  if (!title.ok) return title;
  return { ok: true, value: { ...rest.value, title: title.value } };
}

export interface NewComment {
  author: string;
  body: string;
}

export const MAX_AUTHOR = 100;
export const MAX_COMMENT = 10_000;
// Code points 0 to 31 and 127: no newline or escape can pass for a name.
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/;

function checkAuthor(raw: unknown): Result<string> {
  if (typeof raw !== 'string' || raw.trim() === '') {
    return fail('author is required');
  }
  const author = raw.trim();
  if (author.length > MAX_AUTHOR) {
    return fail(`author must be at most ${MAX_AUTHOR} characters`);
  }
  if (CONTROL.test(author)) {
    return fail('author must not contain control characters');
  }
  return { ok: true, value: author };
}

function checkCommentBody(raw: unknown): Result<string> {
  if (typeof raw !== 'string' || raw.trim() === '') {
    return fail('body is required');
  }
  if (raw.length > MAX_COMMENT) {
    return fail(`body must be at most ${MAX_COMMENT} characters`);
  }
  return { ok: true, value: raw };
}

// A comment is text an agent may have written or will read, so the route
// takes only the two fields it needs: the author, trimmed, and the body as
// written. Anything else in the input is ignored.
export function validateNewComment(input: unknown): Result<NewComment> {
  const fields = asObject(input);
  if (!fields) return fail('request body must be a JSON object');
  const author = checkAuthor(fields.author);
  if (!author.ok) return author;
  const body = checkCommentBody(fields.body);
  if (!body.ok) return body;
  return { ok: true, value: { author: author.value, body: body.value } };
}
