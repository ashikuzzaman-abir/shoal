#!/usr/bin/env node
// Prints the path of Shoal's next migration file: the next free number
// across migrations/ and migrations/applied/, then the name given, in
// snake case. Writes nothing. Run it from the repository root:
//
//   node next-migration.mjs add_due_reminder
//     -> migrations/0007_add_due_reminder.sql
//
// Node's standard library only.
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const FILE = /^(\d{4})_[a-z0-9_]+\.sql$/;
const NAME = /^[a-z0-9]+(_[a-z0-9]+)*$/;

function numbers(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .map((f) => FILE.exec(f))
    .filter(Boolean)
    .map((m) => Number(m[1]));
}

const name = process.argv[2] ?? '';
if (!NAME.test(name)) {
  process.stderr.write(
    'usage: next-migration.mjs <snake_case_name>, for example add_due_reminder\n',
  );
  process.exit(2);
}
if (!existsSync('migrations')) {
  process.stderr.write('next-migration: run it from the repository root\n');
  process.exit(1);
}
const used = [...numbers('migrations'), ...numbers(join('migrations', 'applied'))];
const next = String(Math.max(0, ...used) + 1).padStart(4, '0');
console.log(`migrations/${next}_${name}.sql`);
