import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import BetterSqlite3 from 'better-sqlite3';
import type { Database } from 'better-sqlite3';
import { migrate } from './migrate.ts';

export type { Database };

// Opens the database, applies pending migrations and returns the handle.
// Both the server and the CLI open the file this way. Pass apply: false
// to open without migrating (`shoal migrate` does, to report what ran).
export function openDatabase(
  file: string,
  { apply = true }: { apply?: boolean } = {},
): Database {
  const inMemory = file === ':memory:';
  if (!inMemory) mkdirSync(dirname(file), { recursive: true });
  const db = new BetterSqlite3(file);
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');
  if (!inMemory) db.pragma('journal_mode = WAL');
  if (!apply) return db;
  try {
    migrate(db);
  } catch (err) {
    db.close();
    throw err;
  }
  return db;
}
