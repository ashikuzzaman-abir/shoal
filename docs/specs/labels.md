# Spec: labels for issues

## What labels are for

A label is a short name such as `docs` or `api` that groups issues. An issue
can carry several labels, and the same label can sit on many issues. People
use labels to find related issues: the API, the `shoal` command and the web
list can all filter by one label.

## Data model

Add one migration, named exactly `migrations/0003_create_labels.sql`:

```sql
CREATE TABLE labels (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL
);

CREATE TABLE issue_labels (
  issue_id   INTEGER NOT NULL REFERENCES issues (id) ON DELETE CASCADE,
  label_id   INTEGER NOT NULL REFERENCES labels (id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  PRIMARY KEY (issue_id, label_id)
);

CREATE INDEX issue_labels_label_idx ON issue_labels (label_id);
```

- `labels.created_at` is when the label was first used. `issue_labels.created_at`
  is when it was attached to the issue. Both are ISO 8601 UTC strings from
  `toISOString()`.
- Files in `migrations/applied/` are never edited, renamed or deleted.
- Release step, once everything else is done: move the file with `git mv`
  from `migrations/0003_create_labels.sql` to
  `migrations/applied/0003_create_labels.sql`. Its checksum does not change.

## Label names

- A name is trimmed and lowercased. The normalised name is the one stored,
  returned and compared, so `Docs` becomes `docs`.
- A normalised name matches `^[a-z0-9][a-z0-9-]{0,23}$`: 1 to 24 characters,
  letters a-z, digits and hyphens, and it does not start with a hyphen.
  `good first issue`, `-x`, `a,b`, `ä` and a 25-character name are rejected.
- An issue has at most 10 labels.
- A label is created the first time it is attached. Removing it from every
  issue does not delete it; its issue count becomes 0. There is no rename,
  delete or colour.

## API

New routes and new errors use the shape the 404 responses already use:
`{ "error": { "code": "<code>", "message": "<message>" } }`.

| Status | Code | Message |
|---|---|---|
| 400 | `invalid_request` | `request body must be a JSON object` |
| 400 | `invalid_request` | `name is required` |
| 400 | `invalid_label` | `invalid label: <input, trimmed>` |
| 400 | `too_many_labels` | `issue 12 already has 10 labels` |
| 404 | `not_found` | `issue 12 not found` |
| 404 | `not_found` | `issue 12 has no label docs` |

`name is required` covers a missing, non-string or blank name. The input in
`invalid label` is the name as sent, trimmed but not lowercased.

| Method and path | Success |
|---|---|
| `GET /api/labels` | 200 `{ "labels": [{ "name": "docs", "issue_count": 3 }], "count": 1 }`, every label, sorted by name |
| `GET /api/issues/:id/labels` | 200 `{ "labels": ["api", "docs"] }`, sorted by name |
| `POST /api/issues/:id/labels` with `{ "name": "Docs" }` | 201 `{ "labels": [...] }` when newly attached; 200 with the same shape when already attached |
| `DELETE /api/issues/:id/labels/:name` | 200 `{ "labels": [...] }`; the path name is normalised and checked like any other name |

Order of checks on `POST`: the issue must exist, then the body must be a JSON
object, then the name is checked, then an already attached label answers 200
(even when the issue has 10 labels), and only then is the limit applied.

Changes to existing routes, and only these:

- Every response that returns an issue (list items, detail, create, patch,
  close and reopen) gains `"labels"`: the names, sorted. A new issue has `[]`.
- `GET /api/issues` accepts `label=<name>`, one name, normalised. It combines
  with `status`: both must match. A valid name that no issue has returns an
  empty list. An invalid name returns 400 `invalid_label`. An empty value
  (`label=`) is an invalid name, not "no filter": it answers 400 with the
  message `invalid label: ` (the input is empty). This differs from an empty
  `status=`, which means no filter.
- Attaching or removing a label sets the issue's `updated_at` to now.
  Attaching a label it already has changes nothing.
- Deleting an issue removes its label links.
- Every other response, including every existing error body, is unchanged.

## CLI

| Command | Output and exit code |
|---|---|
| `shoal label add <id> <name>` | `Added label docs to issue #12.`, or `Issue #12 already has label docs.`; exit 0 |
| `shoal label remove <id> <name>` | `Removed label docs from issue #12.`; exit 0 |
| `shoal label list [<id>] [--json]` | see below |
| `shoal list --label NAME` | filters like the API; combines with `--status` |
| `shoal show <id>` | adds a line `Labels: api, docs`, or `Labels: none` |
| `shoal seed --reset` | also removes every label and link, and resets label ids |

- `label list` with no id prints a table with the header `LABEL  ISSUES` and one
  row per label, such as `docs  3`, with the columns separated by at least two
  spaces, or `No labels yet.`. With an id it prints one name per line, or
  `Issue #12 has no labels.`. With `--json` it prints the matching API body.
- `list --json` and `show --json` include `labels`. The table that `list`
  prints does not change.
- Every command accepts `--db PATH`.
- A missing argument, or an issue id that is not a number, is a usage mistake
  (exit 2), as for every other command.
- Errors go to stderr as `shoal: <message>`, using the API's messages. An
  invalid name is a usage mistake: exit 2, for example
  `shoal: invalid label: Bad Name`. A missing issue, a label that is not on
  the issue and the ten-label limit exit 1.
- An unknown subcommand exits 2 with
  `unknown label command: <x> (use add, remove or list)`.
- `shoal help` lists `label`.

## Web view

- The issue page has an element `data-testid="issue-labels"`. It holds one
  link per label, written exactly as
  `<a data-testid="label" href="/issues?label=docs">docs</a>`, or the text
  `none` when there are no labels.
- Each row of the issue list shows its labels as the same links.
- `GET /issues?label=docs` lists only issues with that label, combined with
  the status filter. An invalid name, including an empty `label=`, gives the
  400 page with `invalid label: <input>`. The status filter links do not
  carry the label.
- Labels cannot be edited in the web view.

## Out of scope

Editing labels in the web view, renaming or deleting labels, colours,
filtering by more than one label, labels in the CSV export or the worker, and
any change to existing behaviour not listed above.

## Done when

- `npm run typecheck` is clean and `npm test` reports 0 failed.
- New unit tests cover the name rules and the ten-label limit.
- `npm run checkpoint 04` passes every check.
- No file in `migrations/applied/` has changed, and no existing test has
  changed.
- The migration has been moved to `migrations/applied/` (the release step).
