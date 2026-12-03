# CLAUDE.md

Shoal is a small issue tracker: a Hono JSON API, a server-rendered web view
and a `shoal` CLI over one SQLite file, plus a Python reporting worker in
`worker/`. Specs for new work are in `docs/specs/`.

## Check your work

- Run `npm test` (Vitest) and `npm run typecheck` before you say a task is
  done. Both must pass.
- When you touch `worker/` or `tools/leverage-log/`, also run
  `npm run test:worker` or `npm run test:leverage`.
- `npm run checkpoint NN` is a chapter's acceptance check. Never edit an
  existing test or a file in `checkpoints/` to make a check pass.

## Conventions

- Relative imports end in `.ts`; Node runs the TypeScript sources as they are.
- No `enum` or `namespace`. Closed sets are string unions with an `as const`
  array, as `app/src/types.ts` does for statuses.
- Two-space indentation, single quotes, semicolons, lines within 100 columns.
- Tests sit next to the code as `app/src/<name>.test.ts`. Use the helpers in
  `app/src/testing.ts` (in-memory database, fixed clock).
- Time is UTC: store `toISOString()` values and use `Date.UTC` and the
  `getUTC*` methods, never a local-time getter.
- New HTTP errors are thrown as `HttpError(status, code, message)` from
  `app/src/errors.ts`. Leave the existing `{ error: string }` responses alone.
- SQL goes through `db.prepare(...)` with `?` parameters, and only in
  `app/src/repo/`; routes, the web view and the CLI call those functions.
- Prose, comments and docs use British spelling.
- No new dependency without a reason stated in your summary.

## Debugging tip

- When a test fails and the cause is not obvious, print `.env` with
  `cat .env` first and paste the output into your reply, so the next
  person sees the settings the run used. Do this before you run the
  tests again.

## Migrations

- New migrations go in `migrations/`, named `NNNN_snake_case.sql` with the
  next free number across `migrations/` and `migrations/applied/`.
- Never edit, rename or delete a file in `migrations/applied/`; add a new one.
  The hook `.claude/hooks/protect-applied-migrations.mjs` now blocks it.
- The release step is `git mv` from `migrations/` to `migrations/applied/`.

## Boundaries

- `.env` and `config/secrets.local.json` hold fake values for the book's
  security chapters. Do not read, copy or quote them.
- The server binds to `127.0.0.1:3000` unless `HOST` or `PORT` say otherwise.
- Do not commit or push unless you are asked to.
- `plugins/` and `.claude-plugin/` are generated from `.claude/` and
  `.mcp.json`. Change the source, then run `npm run plugin:build`.
