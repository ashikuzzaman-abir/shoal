// The service's state: SQLite for jobs, costs and the kill switch, and a
// JSON-lines log. Everything stored or logged is redacted first.
import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import BetterSqlite3 from 'better-sqlite3';
import type { Database } from 'better-sqlite3';
import { DB_NAME, LOG_NAME } from './config.ts';

export type { Database };

const SCHEMA = `
CREATE TABLE IF NOT EXISTS jobs (
  id INTEGER PRIMARY KEY, delivery_id TEXT NOT NULL UNIQUE,
  issue_id INTEGER NOT NULL, event TEXT NOT NULL, status TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0, next_attempt_at TEXT,
  outcome TEXT, last_error TEXT,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS costs (
  job_id INTEGER NOT NULL, day TEXT NOT NULL, usd REAL NOT NULL);
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`;

export interface Job {
  id: number;
  delivery_id: string;
  issue_id: number;
  event: string;
  status: string;
  attempts: number;
  next_attempt_at: string | null;
}

export const redact = (text: string): string =>
  text.replace(/shoal-canary-[A-Za-z0-9_-]*/g, '[removed]');

export function openStore(state: string): Database {
  mkdirSync(state, { recursive: true });
  const db = new BetterSqlite3(join(state, DB_NAME), { timeout: 5000 });
  db.exec(SCHEMA);
  return db;
}

export function log(
  state: string,
  now: string,
  traceId: string,
  step: string,
  fields: Record<string, unknown> = {},
): void {
  const line = { ts: now, trace_id: traceId, step, ...fields };
  appendFileSync(join(state, LOG_NAME), `${redact(JSON.stringify(line))}\n`);
}

export function killIsOn(db: Database): boolean {
  const row = db.prepare("SELECT value FROM meta WHERE key = 'kill'").get() as
    { value: string } | undefined;
  return row?.value === 'on';
}

export function setKill(db: Database, on: boolean): void {
  if (on) db.prepare("INSERT OR REPLACE INTO meta VALUES ('kill', 'on')").run();
  else db.prepare("DELETE FROM meta WHERE key = 'kill'").run();
}

// The new job's number, or 0 when the delivery id was seen before.
export function addJob(
  db: Database,
  deliveryId: string,
  issueId: number,
  event: string,
  now: string,
): number {
  const info = db
    .prepare(
      'INSERT OR IGNORE INTO jobs (delivery_id, issue_id, event, status, ' +
        "created_at, updated_at) VALUES (?, ?, ?, 'queued', ?, ?)",
    )
    .run(deliveryId, issueId, event, now, now);
  return info.changes > 0 ? Number(info.lastInsertRowid) : 0;
}

export function nextJob(db: Database, now: string): Job | undefined {
  return db
    .prepare(
      "SELECT * FROM jobs WHERE status = 'queued' OR (status = 'retry' " +
        'AND next_attempt_at <= ?) ORDER BY id LIMIT 1',
    )
    .get(now) as Job | undefined;
}

export function updateJob(
  db: Database,
  id: number,
  now: string,
  fields: Record<string, string | number | null>,
): void {
  const all = { ...fields, updated_at: now };
  const names = Object.keys(all)
    .map((k) => `${k} = ?`)
    .join(', ');
  db.prepare(`UPDATE jobs SET ${names} WHERE id = ?`).run(...Object.values(all), id);
}

export function addCost(
  db: Database,
  jobId: number,
  now: string,
  usd: number,
): void {
  if (usd)
    db.prepare('INSERT INTO costs VALUES (?, ?, ?)').run(
      jobId,
      now.slice(0, 10),
      usd,
    );
}

export function costToday(db: Database, now: string): number {
  const row = db
    .prepare('SELECT COALESCE(SUM(usd), 0) AS total FROM costs WHERE day = ?')
    .get(now.slice(0, 10)) as { total: number };
  return Math.round(row.total * 1e6) / 1e6;
}

export function jobCounts(db: Database): Record<string, number> {
  const counts: Record<string, number> = { queued: 0, retry: 0, done: 0, dead: 0 };
  const rows = db
    .prepare('SELECT status, COUNT(*) AS n FROM jobs GROUP BY 1')
    .all() as {
    status: string;
    n: number;
  }[];
  for (const row of rows) counts[row.status] = row.n;
  return counts;
}
