# Chapter 7: explain back

Reference answers for the reference solution at ch07-end. npm run
verify:end 07 points the checkpoint at this file; a reader writes their own
answers, about their own diff, in worksheets/local/.

## 1. Where does the query stop being text?

Answer: The route reads `q` and, when it is not blank, hands it unchanged
to `searchIssues` in `app/src/search.ts`. There `parseQuery` splits it on
double quotes and keeps only runs of letters and digits, so every other
character is dropped as a separator. Each word, or the words of a quoted
phrase, is written back as one double-quoted FTS5 string, and only that
rebuilt string reaches `MATCH`, as a bound parameter. Inside a quoted
string FTS5 reads `OR`, `NEAR` or `title:` as plain tokens, and `*`, `-`,
`(` or a stray quote never get that far, so nothing a user types can act
as an operator or break the SQL.

## 2. How does the index stay in step?

Answer: Migration 0005 creates `issues_fts` as an external-content FTS5
table over `issues`, plus three triggers. The insert trigger indexes the new
row, the delete trigger sends FTS5 the special delete command with the old
title and body, and the update trigger, which fires only when the title or
the body changes, removes the old text and indexes the new. Because the
triggers live in the database, writes from the API, the CLI, the seed
command, the worker or plain SQL are all covered. The last statement of the
migration runs the rebuild command, which indexes every issue that existed
before it ran.

## 3. What would your tests miss?

Answer: The tests check that title matches come first and that ties go to
the lower id, but not the bm25 order inside each group, so a change that
dropped the bm25 term from the ORDER BY would still pass. Users would see a
long issue that mentions a word once above a short one that is about it.
I would find out from a test with two title matches of different lengths,
or by running the drill with a fourth mutant that sorts each group by id
only.
