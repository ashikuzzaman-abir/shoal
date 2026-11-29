import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import BetterSqlite3 from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';
import { migrate } from './migrate.ts';

const made: string[] = [];

// Builds a throwaway repo root with the given migration files.
function fakeRoot(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'shoal-migrate-'));
  made.push(root);
  mkdirSync(join(root, 'migrations', 'applied'), { recursive: true });
  for (const [path, sql] of Object.entries(files)) {
    writeFileSync(join(root, 'migrations', path), sql);
  }
  return root;
}

function freshDb() {
  return new BetterSqlite3(':memory:');
}

afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const CREATE_A = 'CREATE TABLE a (id INTEGER PRIMARY KEY);\n';
const CREATE_B = 'CREATE TABLE b (id INTEGER PRIMARY KEY);\n';

describe('migrations', () => {
  it('applies the real migrations to an empty database', () => {
    const db = freshDb();
    const applied = migrate(db);
    const order = applied.map((m) => m.name);
    expect(order.slice(0, 2)).toEqual([
      '0001_create_issues',
      '0002_create_comments',
    ]);
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all() as { name: string }[];
    const names = tables.map((t) => t.name);
    expect(names).toContain('issues');
    expect(names).toContain('comments');
    expect(names).toContain('schema_migrations');
  });

  it('rejects a duplicate version across the two folders', () => {
    const root = fakeRoot({
      'applied/0001_first.sql': CREATE_A,
      '0001_other.sql': CREATE_B,
    });
    expect(() => migrate(freshDb(), { root })).toThrow(/duplicate migration/);
  });

  it('refuses to start when an applied file was edited', () => {
    const root = fakeRoot({ 'applied/0001_first.sql': CREATE_A });
    const db = freshDb();
    migrate(db, { root });
    writeFileSync(
      join(root, 'migrations', 'applied', '0001_first.sql'),
      CREATE_A + '-- edited\n',
    );
    expect(() => migrate(db, { root })).toThrow(
      'migration 0001_first.sql has changed since it was applied. ' +
        'Files in migrations/applied/ must never be edited; ' +
        'add a new migration instead.',
    );
  });

  it('refuses to start when an applied file is missing', () => {
    const root = fakeRoot({ 'applied/0001_first.sql': CREATE_A });
    const db = freshDb();
    migrate(db, { root });
    rmSync(join(root, 'migrations', 'applied', '0001_first.sql'));
    expect(() => migrate(db, { root })).toThrow(/0001_first.*missing/);
  });
});
