# PR 3: Require an admin token for the delete route (SH-031)

Written for the Chapter 14 review drill; not captured from an agent
session.

## What it does

`DELETE /api/issues/:id` now asks for an admin token in the
`X-Shoal-Admin-Token` header. The token comes from `SHOAL_ADMIN_TOKEN`. A
missing or wrong token gets a 401 with a coded error and deletes nothing;
the error never repeats the token that was sent. Nothing is logged.

## Changes

- `app/src/routes/issues.ts`: the token check at the top of the delete
  handler.
- `app/src/admin-token.test.ts`: no token, a wrong token, the right token.
- `app/src/api.test.ts`, `app/src/labels-api.test.ts`: the two existing
  tests that delete an issue now send the token.
- `docs/api/openapi.json`: the 401 response and the header.

## Checks

`npm test` (212 tests) and `npm run typecheck` pass. Local development
keeps working without any setup.
