---
name: add-migration
description: Add a database migration to Shoal, a new SQL file with the next free number, a test against the new schema and the release step. Use when a change adds or alters a table, a column or an index, or when a request mentions a migration or the schema.
argument-hint: "[snake_case_name]"
---

# Add a migration the Shoal way

A schema change in Shoal is always a new file. Follow these steps in order.

## 1. Name the file

Print the next free number and the file name:

```text
node ${CLAUDE_SKILL_DIR}/scripts/next-migration.mjs <snake_case_name>
```

For example `add_due_reminder` prints
`migrations/0007_add_due_reminder.sql`. The number is one more than the
highest in `migrations/` and `migrations/applied/` together. The script
writes no file.

## 2. Write the SQL

Create that file in `migrations/` (not in `applied/`). Start it with a
comment that says what the change is for and which backlog task or spec
asks for it, as `migrations/applied/0006_add_assignee.sql` does. Plain
SQLite: `CREATE TABLE`, `ALTER TABLE ... ADD COLUMN`, `CREATE INDEX`.

## 3. Never touch what is released

Never edit, rename or delete a file in `migrations/applied/`. A mistake in
a released migration is fixed by another new migration. The
protect-applied-migrations hook blocks the edit anyway; do not work around
it.

## 4. Test the new schema

`memoryDb()` in `app/src/testing.ts` applies every migration, pending ones
included. Add a test next to the code that uses the change (for example a
repository test in `app/src/repo/`) and run `npm test`. SQL stays in
`app/src/repo/`.

## 5. The release step

When the feature is done and `npm test` passes, move the file with
`git mv migrations/<file> migrations/applied/<file>` in the same commit
as the feature. Nothing else changes it after that.
