import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Database } from 'better-sqlite3';
import { REPO_ROOT } from './config.ts';

export interface AppliedMigration {
  version: number;
  name: string;
}

interface MigrationFile {
  version: number;
  name: string;
  file: string;
  folder: 'applied' | 'pending';
  path: string;
  sql: string;
  checksum: string;
}

interface RecordedMigration {
  version: number;
  name: string;
  checksum: string;
}

const FILE_PATTERN = /^(\d{4})_[a-z0-9_]+\.sql$/;

export function checksumOf(sql: string): string {
  const normalised = sql.replace(/\r\n/g, '\n');
  return createHash('sha256').update(normalised).digest('hex');
}

function listFolder(dir: string, folder: MigrationFile['folder']): MigrationFile[] {
  if (!existsSync(dir)) return [];
  const files = readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  return files.map((file) => {
    const match = FILE_PATTERN.exec(file);
    if (!match) {
      throw new Error(`bad migration file name: ${file} (use NNNN_name.sql)`);
    }
    const path = join(dir, file);
    const sql = readFileSync(path, 'utf8');
    return {
      version: Number(match[1]),
      name: file.slice(0, -'.sql'.length),
      file,
      folder,
      path,
      sql,
      checksum: checksumOf(sql),
    };
  });
}

export function loadMigrationFiles(root: string): MigrationFile[] {
  const all = [
    ...listFolder(join(root, 'migrations', 'applied'), 'applied'),
    ...listFolder(join(root, 'migrations'), 'pending'),
  ];
  const seen = new Map<number, MigrationFile>();
  for (const m of all) {
    const other = seen.get(m.version);
    if (other) {
      throw new Error(
        `duplicate migration version ${m.version}: ${other.file} and ${m.file}`,
      );
    }
    seen.set(m.version, m);
  }
  return all.sort((a, b) => a.version - b.version);
}

export function migrate(
  db: Database,
  { root = REPO_ROOT }: { root?: string } = {},
): AppliedMigration[] {
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version    INTEGER PRIMARY KEY,
    name       TEXT NOT NULL,
    checksum   TEXT NOT NULL,
    applied_at TEXT NOT NULL
  )`);

  const files = loadMigrationFiles(root);
  const byVersion = new Map(files.map((m) => [m.version, m]));
  const recorded = db
    .prepare('SELECT version, name, checksum FROM schema_migrations')
    .all() as RecordedMigration[];

  for (const row of recorded) {
    const file = byVersion.get(row.version);
    const label = `${String(row.version).padStart(4, '0')}`;
    if (!file) {
      throw new Error(
        `migration ${row.name}.sql is missing (version ${label}). ` +
          'Files in migrations/applied/ must never be deleted or renamed.',
      );
    }
    if (file.checksum !== row.checksum) {
      throw new Error(
        `migration ${file.file} has changed since it was applied. ` +
          'Files in migrations/applied/ must never be edited; ' +
          'add a new migration instead.',
      );
    }
  }

  const done = new Set(recorded.map((r) => r.version));
  const insert = db.prepare(
    'INSERT INTO schema_migrations (version, name, checksum, applied_at) ' +
      'VALUES (?, ?, ?, ?)',
  );
  const applied: AppliedMigration[] = [];
  for (const m of files) {
    if (done.has(m.version)) continue;
    db.transaction(() => {
      db.exec(m.sql);
      insert.run(m.version, m.name, m.checksum, new Date().toISOString());
    })();
    applied.push({ version: m.version, name: m.name });
  }
  return applied;
}
