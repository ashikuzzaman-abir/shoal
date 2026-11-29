# Spec: issue priority

## What priority is for

Every issue gets a priority, so that people can see at a glance what needs
attention first and filter the list down to it. There are four priorities,
from least to most pressing: `low`, `normal`, `high` and `urgent`. An issue
that nobody has ranked is `normal`.

## Data model

- `priority` is one of the four exact, lowercase words above. Every issue has
  one; it is never null. `High`, `URGENT` and `medium` are not priorities.
- The change is made by migration `0004_add_priority`, in the file
  `migrations/0004_add_priority.sql`. After it has run, on a new database
  and on one that already holds issues:
  - `issues.priority` is `TEXT NOT NULL DEFAULT 'normal'`, with a `CHECK`
    that allows only the four values.
  - Every issue that existed before the migration reads as `normal`.
  - The list filter combines status and priority, so the index on `status`
    alone, `issues_status_idx`, no longer exists, and
    `issues_status_priority_idx` on `(status, priority)` takes its place.
- Release step, once everything else is done: move the file with `git mv`
  from `migrations/0004_add_priority.sql` to
  `migrations/applied/0004_add_priority.sql`. Its checksum does not change.

## API

The error below is the one every surface shows for a value that is not a
priority:

```text
priority must be one of low, normal, high, urgent
```

- Every response that returns an issue (list items, detail, create, patch,
  close and reopen) includes `"priority"`.
- `POST /api/issues` accepts an optional `priority`. Without one, the issue
  is `normal`.
- `PATCH /api/issues/:id` accepts `priority`. A patch that changes only the
  priority sets `updated_at` like any other patch.
- A `priority` in a create or patch body that is not one of the four words
  (including `null`, a number and `High`) answers 400 with the same shape a
  bad status gets today, and nothing is written:

```json
{ "error": "priority must be one of low, normal, high, urgent" }
```

- `GET /api/issues` accepts `priority=<value>`, one value, matched exactly.
  It combines with `status` and `label`: every filter given must match. A
  valid priority that no issue has returns an empty list. Any other value,
  including an empty `priority=`, answers 400 in the shape the label filter
  uses:

```json
{
  "error": {
    "code": "invalid_priority",
    "message": "priority must be one of low, normal, high, urgent"
  }
}
```

- The order of the list does not change. Every other response, including
  every existing error body, is unchanged.

## CLI

| Command | Change |
|---|---|
| `shoal create <title> --priority P` | sets the priority; without it, `normal` |
| `shoal edit <id> --priority P` | changes it; `--priority` alone is a change |
| `shoal list --priority P` | filters like the API; combines with `--status` and `--label` |
| `shoal show <id>` | adds the line `Priority: high` straight after the `Status:` line |

- `create --json`, `list --json` and `show --json` include `priority`. The
  table that `list` prints does not change.
- A value that is not a priority is a usage mistake: exit 2, with
  `shoal: priority must be one of low, normal, high, urgent` on stderr.
- `edit` with nothing to change now says
  `nothing to change; pass --title, --body, --due, --status or --priority`.
- `--help` for `create`, `edit` and `list` shows `--priority`.

## Web view

- The issue page has an element with `data-testid="issue-priority"` whose
  text is the priority, for example
  `<span data-testid="issue-priority">high</span>`.
- Each row of the issue list has a cell with `data-testid="issue-priority"`
  holding its priority, under a `Priority` heading.
- The new-issue form has a `<select name="priority">` with one option per
  priority, in the order above, each with the priority as its value, and
  `normal` selected. A posted value that is not a priority gives the form
  again with status 400 and the message above. A form without the field
  creates a `normal` issue.
- The priority cannot be changed from the issue page.

## Out of scope

The worker and the CSV export, sorting by priority, a priority filter on the
web list, changing the priority in the web view, priorities in
`fixtures/issues.json` (seeded issues are `normal`), and any change to
existing behaviour not listed above.

## Done when

- `npm run typecheck` is clean and `npm test` reports 0 failed.
- New tests, next to the code as `app/src/<name>.test.ts`, cover the
  priority rules.
- `npm run checkpoint 05` passes checks 1 to 4 and 6 to 8. Checks 5
  (CLAUDE.md) and 9 (the Leverage Log) are not part of this task.
- The migration has been moved to `migrations/applied/` (the release step).
