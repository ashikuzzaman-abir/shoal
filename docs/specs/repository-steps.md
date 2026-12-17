# Spec: a repository layer, in five steps

## Why

Every route handler, web page and CLI command in Shoal builds its own
SQL. The same queries are written three times, and a change to the schema
means hunting through all of them (BACKLOG.md, SH-008). This work moves
every statement into one place, `app/src/repo/`, which the API, the web
view and the CLI all call. Nothing a user can see changes.

## The layer

```text
app/src/repo/
  issues.ts     find, list, create, update, change status, delete, seed
  comments.ts   the comments of an issue, add one, counts for many issues
  labels.ts     the labels of one or many issues, attach, detach, totals
  search.ts     the full-text query behind searchIssues
```

- Each module exports plain functions that take the database handle
  first, as `searchIssues(db, options)` does. No classes, no new
  dependency, no query builder.
- SQL is issued only through `db.prepare(...)` and `db.exec(...)`, and
  only inside `app/src/repo/`. Outside it, only `app/src/db.ts`,
  `app/src/migrate.ts` and `app/src/testing.ts` keep SQL.
- The repository returns rows and plain values. Parsing input, checking
  it and choosing an error message stay where they are now, in the
  surfaces and in `validate.ts`, `labels.ts`, `priority.ts` and
  `status-filter.ts`.
- `app/src/search.ts` stays the seam that Chapter 7's tests and mutation
  drill import: it keeps `searchIssues` and `parseQuery`, and only its SQL
  moves to `app/src/repo/search.ts`.

## What must not change

Every status code, JSON body, page and CLI line stays exactly as it is,
including the parts nobody would design on purpose: the two error styles
in the API (`{ "error": "..." }` next to `{ "error": { code, message } }`)
and the 500 for a comment posted without an author. Those are separate
backlog tasks (SH-014, SH-015). A refactor that also fixes them is two
changes in one, and the golden suite will report it.

## The five steps

Do them in order, and commit after each one, so that a step that goes
wrong can be thrown away without losing the ones before it.

### Step 1. Map the persistence code and pin its behaviour

Find every place that talks to the database, and what each surface does
with the result. Then write characterisation tests in
`app/src/characterisation.test.ts`: at least ten tests that record what
Shoal does today through its API, its web pages and its CLI, using the
helpers in `app/src/testing.ts`. They describe the code as it is, not as
it should be. Pin what a user or a client can see, not something a later
step removes, such as the list page's one count query per row (step 3).

Done when: the new tests pass against the code you have not touched yet.

### Step 2. Give the API a repository

Create the modules above and move every statement out of
`app/src/routes/` into them.

Done when: no SQL is left in `app/src/routes/`, and every test passes.

### Step 3. Move the web pages, and count comments in one query

Move every statement out of `app/src/web/pages.ts`. The list page now
runs one count query per row; read the counts for all the rows on the
page with one grouped query instead. The missing index on
`comments.issue_id` is out of scope (SH-016).

Done when: no SQL is left in `app/src/web/`, and the list page runs the
same number of statements for three issues as for forty.

### Step 4. Route the CLI through the same layer as the API

Done when: no SQL is left in `app/src/cli/`.

### Step 5. Move search, and hand over

Move the SQL in `app/src/search.ts` into `app/src/repo/search.ts`. Then
write the handoff note (`worksheets/ch08-handoff.md`) for whoever picks
this up next.

Done when: `npm run checkpoint 08` passes checks 1 to 9.

## Out of scope

The error styles and the comment validation (SH-014, SH-015), the index on
`comments.issue_id` (SH-016), any new feature, any change to a migration,
and the Python worker, which reads the database itself.

## How this work is checked

- The golden suite, `checkpoints/08/behaviour.accept.ts`, drives the API,
  the web view and the CLI over a seeded database and compares every
  answer with `checkpoints/08/golden.json`, recorded from Shoal at
  `ch08-start`. It passes before you start and must still pass at the end.
- Your own characterisation tests from step 1 count separately: at least
  ten, in `app/src/characterisation.test.ts` or in files named
  `app/src/characterisation-<name>.test.ts`.
- A scan of `app/src/routes`, `app/src/web` and `app/src/cli` finds any
  `prepare(` or `exec(` call and any string that reads as SQL.

## Done when

- `npm run typecheck` is clean and `npm test` reports 0 failed.
- `npm run checkpoint 08` passes checks 1 to 8. Checks 9 (the handoff
  note) and 10 (the Leverage Log, with the cost of at least one session)
  are yours to do after the work.
- No test that existed at `ch08-start` has changed, and neither has
  `golden.json`.
