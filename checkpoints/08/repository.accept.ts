// Acceptance test for step 3 of docs/specs/repository-steps.md: the web
// list page reads its comment counts with one grouped query, so the number
// of statements it runs does not grow with the number of rows.
//
// The test wraps the database handle's prepare and exec before the app
// sees it and counts every statement run (each all, get, run or iterate
// call, and each exec). It uses only createApp and openDatabase, so it
// does not care how app/src/repo/ is organised.
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../../app/src/app.ts';
import { openDatabase } from '../../app/src/db.ts';
import type { Database } from '../../app/src/db.ts';

const T0 = '2026-12-01T09:00:00.000Z';
const RUNS = ['all', 'get', 'run', 'iterate'] as const;

const openDbs: Database[] = [];
afterEach(() => {
  for (const db of openDbs.splice(0)) if (db.open) db.close();
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;

function counted(db: Database): { count: () => number; reset: () => void } {
  let n = 0;
  const loose = db as Loose;
  const prepare = db.prepare.bind(db);
  const exec = db.exec.bind(db);
  loose.prepare = (sql: string) => {
    const stmt = prepare(sql) as Loose;
    for (const name of RUNS) {
      const original = stmt[name].bind(stmt);
      stmt[name] = (...args: unknown[]) => {
        n += 1;
        return original(...args);
      };
    }
    return stmt;
  };
  loose.exec = (sql: string) => {
    n += 1;
    return exec(sql);
  };
  return { count: () => n, reset: () => void (n = 0) };
}

// A database with `issues` open issues, each with two comments, written
// with plain SQL before the counting starts.
function seeded(issues: number) {
  const db = openDatabase(':memory:');
  openDbs.push(db);
  const addIssue = db.prepare(
    'INSERT INTO issues (title, body, status, created_at, updated_at) ' +
      "VALUES (?, '', 'open', ?, ?)",
  );
  const addComment = db.prepare(
    'INSERT INTO comments (issue_id, author, body, created_at) VALUES (?, ?, ?, ?)',
  );
  for (let i = 1; i <= issues; i += 1) {
    const stamp = `2026-11-${String((i % 28) + 1).padStart(2, '0')}T08:00:00.000Z`;
    const id = Number(addIssue.run(`Issue number ${i}`, stamp, stamp).lastInsertRowid);
    addComment.run(id, 'Ines', 'First.', stamp);
    addComment.run(id, 'Tomas', 'Second.', stamp);
  }
  const meter = counted(db);
  const app = createApp({ db, now: () => new Date(T0) });
  return { app, meter };
}

async function listPage(issues: number): Promise<{ statements: number; html: string }> {
  const { app, meter } = seeded(issues);
  meter.reset();
  const res = await app.request('/issues');
  const html = await res.text();
  expect(res.status).toBe(200);
  return { statements: meter.count(), html };
}

describe('repository layer', () => {
  it('runs as many statements for a list of 40 issues as for 3', async () => {
    const small = await listPage(3);
    const large = await listPage(40);
    expect(
      large.statements,
      `the list page ran ${small.statements} statements for 3 issues and ` +
        `${large.statements} for 40`,
    ).toBe(small.statements);
  });

  it('still shows each row with its comment count', async () => {
    const { html } = await listPage(40);
    const rows = html.match(/data-testid="issue-row"/g) ?? [];
    expect(rows).toHaveLength(40);
    const counts = [...html.matchAll(/<td>(\d+)<\/td>\s*<td>2026-/g)].map((m) => m[1]);
    expect(counts).toHaveLength(40);
    expect(new Set(counts)).toEqual(new Set(['2']));
  });
});
