# Checklist: a new or changed endpoint

Tick each line before you say the work is done. Each one names the place to
look, so it can be checked, not just believed.

## Code

- [ ] The rules for the new value live in `app/src/<name>.ts`, with an error
      class and one shared message, and `app/src/<name>.test.ts` tests them.
- [ ] Every new SQL statement is in `app/src/repo/`, through `db.prepare`
      with `?` parameters. `git diff` shows no SQL in `routes/`, `web/` or
      `cli/`.
- [ ] A schema change is a new file in `migrations/` with the next free
      number. Nothing in `migrations/applied/` was edited, renamed or
      deleted.
- [ ] The route is in `app/src/routes/` and registered in `app/src/app.ts`.
- [ ] Every new error is thrown as `HttpError` or `NotFoundError`; no new
      `c.json({ error: '...' })`.
- [ ] Imports end in `.ts`; no `enum` or `namespace`; times are UTC
      (`toISOString()`).

## Tests and description

- [ ] `app/src/<name>-api.test.ts` covers success, every error code and
      message, and `updated_at`.
- [ ] CLI and web changes have their own colocated tests.
- [ ] `docs/api/openapi.json` has each new path, method, query parameter
      and issue field; `npx vitest run app/src/openapi.test.ts` passes.
- [ ] No existing test was edited to make it pass.

## Checks

- [ ] `npm test` reports 0 failed.
- [ ] `npm run typecheck` is clean.
- [ ] `npm run checkpoint NN` for the chapter, and its output read.
- [ ] The release step: `git mv` the migration to `migrations/applied/`.
