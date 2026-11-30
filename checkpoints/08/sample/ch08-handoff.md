# Chapter 8: handoff note

<!-- Reference answer for npm run verify:end 08. It is written as if at the
end of step 3 of docs/specs/repository-steps.md, the point where the
chapter clears the session and resumes from the note. It describes the
reference solution at ch08-end, not anyone's session. -->

## State

Steps 1 to 3 of docs/specs/repository-steps.md are done and committed, one
commit per step, on a branch made from ch08-start. The working tree is
clean. app/src/routes/ and app/src/web/ hold no SQL; app/src/cli/ still
does (commands.ts and seed.ts), which is step 4.

## Done

Step 1: app/src/characterisation.test.ts, 15 tests over the API, the web
view and the CLI, written and passing before any SQL moved. Step 2:
app/src/repo/issues.ts, comments.ts and labels.ts, and every route in
app/src/routes/ calls them. Step 3: app/src/web/pages.ts calls the same
modules, and the list page reads every row's comment count with one
grouped query (commentCounts in repo/comments.ts). npm test and npm run
typecheck were run after each step and passed.

## Next

Step 4 first: in app/src/cli/commands.ts, replace each db.prepare call
with the repository function the routes already use for the same job
(findIssue, listIssues, insertIssue, attachLabel and so on). Then move the
two statements in app/src/cli/seed.ts into countIssues and loadSeed in
repo/issues.ts. Then step 5: move the FTS5 query from app/src/search.ts to
app/src/repo/search.ts.

## Decisions

The repository functions take the database handle first and return rows,
as searchIssues does; no classes. Checking input and choosing error
messages stay in the surfaces. addComment passes the issue id and author
to SQLite unchanged, because the API route does today: a missing author
must still give a 500 (SH-014 fixes that later, not this refactor).
app/src/search.ts stays as the seam Chapter 7's tests import.

## Traps

Step 4 can be read as "make the CLI call the HTTP API". That reading is
wrong: the CLI must work with no server, and the golden suite and the
characterisation tests run it with the database handed in. "The same
layer" means the modules in app/src/repo/. Never edit golden.json or a test
that existed at ch08-start; if the golden suite fails, the code changed
behaviour.

## How to verify

Run npm test and npm run typecheck; both must be clean. Then run
npm run checkpoint 08. After step 4, checks 1 to 3 and 5 to 8 pass; check
4 waits for step 5, because it still finds the SQL in app/src/search.ts.
After step 5, checks 1 to 8 pass, and 9 and 10 are this note and the log.
