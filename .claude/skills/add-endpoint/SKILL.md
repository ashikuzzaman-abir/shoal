---
name: add-endpoint
description: Add or change an HTTP API endpoint in Shoal the way the existing routes are built, with a validation module, a repository function, a route that throws HttpError, a colocated test and the OpenAPI entry. Use when a request adds a route under /api, changes what an endpoint accepts or returns, or adds a field to an issue.
argument-hint: "[name] [METHOD] [path]"
---

# Add an endpoint the Shoal way

Shoal's routes all follow one pattern. Follow it for every new or changed
route under `/api`, in this order, and tick off [the checklist](checklist.md)
before you say the work is done.

## 1. Start from the skeleton

Print a skeleton for the route, its validation module and its test:

```text
node ${CLAUDE_SKILL_DIR}/scripts/new-route.mjs <name> <METHOD> <path>
```

For example `assignee PUT /api/issues/:id/assignee`. The script writes no
files; copy what it prints into place and adapt it.

## 2. Rules in their own module

Put the rules for the new value in `app/src/<name>.ts`: a normalise or parse
function, an error class, and the one message every surface shows (see
`app/src/labels.ts` and `app/src/priority.ts`). Unit-test it in
`app/src/<name>.test.ts`.

## 3. SQL only in the repository

Add a function to the right module in `app/src/repo/`, through
`db.prepare` with `?` parameters. No SQL anywhere else. A schema change is a
new migration in `migrations/`, named `NNNN_snake_case.sql` with the next
free number; never edit `migrations/applied/`. Moving the file there with
`git mv` is the last step, when everything else passes.

## 4. The route

Put the handler in `app/src/routes/`, register it in `app/src/app.ts`, and
throw `HttpError(status, code, message)` or `NotFoundError` for every
error, in the `{ "error": { "code", "message" } }` shape. Never add a new
`{ error: string }` body. Check in the order the spec gives (usually: the
issue exists, the body is a JSON object, then the value).

## 5. A colocated test

Write `app/src/<name>-api.test.ts` with the helpers in `app/src/testing.ts`
(`testApp`, `addIssue`, `sendJson`, the fixed clock `NOW`). Cover success,
every error code and message, and whether `updated_at` moves.

## 6. The OpenAPI entry

Describe each new route, parameter and issue field in
`docs/api/openapi.json`. `app/src/openapi.test.ts` fails until the routes,
the entries and the Issue schema agree.

## 7. The other surfaces, then the checks

Make the CLI and web changes the spec asks for, with their own colocated
tests, then run `npm test`, `npm run typecheck` and the chapter's
`npm run checkpoint NN`. Report what each printed.
