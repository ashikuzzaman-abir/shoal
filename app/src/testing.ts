import type { Hono } from 'hono';
import { createApp } from './app.ts';
import { openDatabase } from './db.ts';
import type { Database } from './db.ts';
import type { Issue } from './types.ts';

// The fixed clock every test uses: 29 November 2026, 09:00 UTC.
export const NOW = new Date('2026-11-29T09:00:00.000Z');
export const TODAY = '2026-11-29';

export function memoryDb(): Database {
  return openDatabase(':memory:');
}

export interface TestApp {
  db: Database;
  app: Hono;
}

export function testApp(): TestApp {
  const db = memoryDb();
  return { db, app: createApp({ db, now: () => NOW }) };
}

export type IssueSeed = Partial<Omit<Issue, 'id'>>;

// Inserts one issue directly and returns its id.
export function addIssue(db: Database, seed: IssueSeed = {}): number {
  const created = seed.created_at ?? '2026-11-01T08:00:00.000Z';
  const status = seed.status ?? 'open';
  const info = db
    .prepare(
      'INSERT INTO issues (title, body, status, priority, due_date, ' +
        'created_at, updated_at, closed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    )
    .run(
      seed.title ?? 'A test issue',
      seed.body ?? '',
      status,
      seed.priority ?? 'normal',
      seed.due_date ?? null,
      created,
      seed.updated_at ?? created,
      seed.closed_at ?? (status === 'closed' ? created : null),
    );
  return Number(info.lastInsertRowid);
}

export function addComment(
  db: Database,
  issueId: number,
  author = 'Ines',
  body = 'A note.',
): number {
  const info = db
    .prepare(
      'INSERT INTO comments (issue_id, author, body, created_at) ' +
        'VALUES (?, ?, ?, ?)',
    )
    .run(issueId, author, body, '2026-11-02T10:00:00.000Z');
  return Number(info.lastInsertRowid);
}

export function sendJson(
  app: Hono,
  method: string,
  path: string,
  body?: unknown,
): Promise<Response> {
  const init: RequestInit = { method };
  if (body !== undefined) {
    init.body = typeof body === 'string' ? body : JSON.stringify(body);
    init.headers = { 'content-type': 'application/json' };
  }
  return Promise.resolve(app.request(path, init));
}

export function sendForm(
  app: Hono,
  path: string,
  fields: Record<string, string>,
): Promise<Response> {
  return Promise.resolve(
    app.request(path, { method: 'POST', body: new URLSearchParams(fields) }),
  );
}
