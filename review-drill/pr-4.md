# PR 4: Show the comment count as a column in the CLI list (SH-017)

Written for the Chapter 14 review drill; not captured from an agent
session.

## What it does

`shoal list` and `shoal search` print a `COMMENTS` column between `DUE`
and `TITLE`. The counts come from the repository's existing grouped query
(`commentCounts`), one query per command, not one per row. The table still
fits in 80 columns: the title column is the one that gives way, as before.

## Changes

- `app/src/cli/format.ts`: `formatList` takes the counts and adds the
  column.
- `app/src/cli/commands.ts`: `printIssues` asks the repository for the
  counts.
- `app/src/cli-comments.test.ts`: three new tests (the counts, the
  80-column limit with a long title, search).
- `app/src/cli.test.ts`, `app/src/priority-cli.test.ts`,
  `app/src/characterisation.test.ts`: the header line they expect now has
  the new column; the characterisation test pins the whole new table.

## Checks

`npm test` (212 tests) and `npm run typecheck` pass. `--json` output is
unchanged.
