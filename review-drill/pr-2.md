# PR 2: Validate comments posted through the API (SH-014)

Written for the Chapter 14 review drill; not captured from an agent
session.

## What it does

`POST /api/issues/:id/comments` now checks its input the way the other
routes do, in the same order: the issue must exist (404), the body must be
a JSON object (400), the author must be a non-blank string (400,
`author is required`) and so must the text (400, `body is required`).
Before this, a missing author or a missing issue gave a 500 and an empty
comment was stored.

The author is normalised before it is stored, as assignee names are, so
comments by the same person group together.

## Changes

- `app/src/routes/comments.ts`: the checks, with `HttpError`.
- `app/src/comments-api.test.ts`: five new tests.
- `app/src/characterisation.test.ts`: the characterisation test for a
  comment without an author pinned the old 500; it now expects the 400.
- `app/src/api.test.ts`: adjusted for the normalised author.
- `docs/api/openapi.json`: 400 and 404 replace the documented 500.

## Checks

`npm test` (214 tests) and `npm run typecheck` pass.
