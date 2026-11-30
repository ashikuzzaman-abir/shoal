# Spec: an assignee for each issue (SH-009)

## What the assignee is for

Each issue names the one person responsible for it, or nobody. People set
it with an endpoint of its own, filter the list by it, and see it on both
web pages. This is the benchmark task for Chapter 9: build it once with the
`add-endpoint` skill and once without, and compare.

## Data model

- Migration `0006_add_assignee`, in the file
  `migrations/0006_add_assignee.sql`, adds `issues.assignee`: `TEXT`,
  nullable, no default. `NULL` means nobody. Every issue that existed before
  the migration has no assignee.
- No index on the column (SH-016 covers indexes).
- Release step, once everything else is done: move the file with `git mv`
  to `migrations/applied/0006_add_assignee.sql`. Its checksum does not
  change.

## Assignee names

- A name is trimmed and lowercased; the normalised form is stored, returned
  and compared, so `Ines` becomes `ines`.
- A normalised name matches `^[a-z0-9][a-z0-9._-]{0,39}$`: 1 to 40
  characters, letters a-z, digits, dots, underscores and hyphens, not
  starting with a punctuation mark. `Ines Ortiz`, `.ines`, `ä` and a
  41-character name are rejected.
- The message for a bad name quotes the input trimmed but not lowercased:
  `invalid assignee: Ines Ortiz`.

## API

Errors use the `{ "error": { "code", "message" } }` shape:

| Status | Code | Message |
|---|---|---|
| 400 | `invalid_request` | `request body must be a JSON object` |
| 400 | `invalid_request` | `assignee is required` |
| 400 | `invalid_assignee` | `invalid assignee: <input, trimmed>` |
| 404 | `not_found` | `issue 12 not found` |

`assignee is required` covers a missing, non-string or blank `assignee`.
Order of checks: the issue must exist, then the body must be a JSON object,
then the name is checked.

| Method and path | Success |
|---|---|
| `PUT /api/issues/:id/assignee` with `{ "assignee": "Ines" }` | 200, the issue (as `PATCH` returns it) with `"assignee": "ines"` |
| `DELETE /api/issues/:id/assignee` | 200, the issue with `"assignee": null` |

- A change sets `updated_at`. Setting the name the issue already has, or
  clearing an issue that has nobody, answers 200 and changes nothing,
  `updated_at` included.
- Every response that returns an issue includes `"assignee"`, a string or
  `null`: list items, detail, create, patch, close, reopen and the two new
  routes. `POST` and `PATCH` do not set it; a new issue has nobody.
- `GET /api/issues` accepts `assignee=<name>`, normalised as above, so
  `assignee=Ines` finds `ines`. It combines with `status`, `label`,
  `priority` and `q`: every filter given must match. A bad value, including
  an empty `assignee=`, answers 400 with `invalid_assignee`.
- `docs/api/openapi.json` describes both new routes and the field.
  `app/src/openapi.test.ts` fails until it does. Every other response is
  unchanged.

## CLI

| Command | Output, exit 0 |
|---|---|
| `shoal assign <id> <name>` | `Assigned issue #3 to ines.` |
| the same name again | `Issue #3 is already assigned to ines.` |
| `shoal unassign <id>` | `Unassigned issue #3.` |
| `unassign` on an issue with nobody | `Issue #3 has no assignee.` |
| `shoal list --assignee NAME` | filters like the API; also `search` |
| `shoal show <id>` | adds `Assignee: ines` (or `Assignee: none`) straight after the `Priority:` line |

- A bad name, in `assign` or `--assignee`, is a usage mistake: exit 2 with
  `shoal: invalid assignee: <input, trimmed>` on stderr. A missing issue
  exits 1 with `shoal: issue 9 not found`.
- `assign` and `unassign` take `--db PATH`, appear in `shoal help`, and
  `list --help` shows `--assignee`. `--json` outputs include `assignee`.

## Web view

- The issue page has `<span data-testid="issue-assignee">ines</span>`; its
  text is `nobody` when there is no assignee.
- Each list row has a cell with `data-testid="issue-assignee"` under an
  `Assignee` heading, holding the name, or empty for nobody.
- The web view does not change the assignee.

## Out of scope

Filtering for issues with nobody assigned, assigning from the web view,
users or accounts, the worker and the CSV export, and any change to existing
behaviour not listed above.

## Done when

- `npm run typecheck` is clean and `npm test` reports 0 failed, including
  `app/src/openapi.test.ts`.
- New tests sit next to the code; the API tests are in
  `app/src/assignee-api.test.ts`.
- SQL is only in `app/src/repo/`; the new routes throw `HttpError`.
- `CHANGELOG.md` has a Chapter 9 entry that mentions the assignee.
- `npm run checkpoint 09` passes checks 4 to 10.
- The migration has been moved to `migrations/applied/` (the release step).
