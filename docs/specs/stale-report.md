# Spec: the stale-issue report (SH-012)

## What it is for

Before a backlog review, someone wants the issues nobody has touched for
a month, oldest first. The Python worker gains a read-only report. It
uses the standard library only and never writes to the database.

## Command

```text
npm run worker -- stale-report [--db PATH] [--days N] [--today D] [--json]
```

- `--db`: as the other worker commands (`--db`, then `SHOAL_DB`, then
  `data/shoal.db`). A missing file exits 1, as they do.
- `--days N`: a whole number from 1 to 3650, default 30. Anything else is
  a usage mistake: exit 2, and the message names `--days`.
- `--today D`: treat this UTC date (`YYYY-MM-DD`) as today. Default: the
  UTC date now. A bad date exits 2. The worker's today is UTC on purpose:
  `SHOAL_TZ_OFFSET` does not apply to it.

## Which issues are stale

- Status `open` or `in_progress`. Closed issues never appear.
- Last activity: the latest of the issue's `updated_at` and the
  `created_at` of each of its comments, taken as a UTC calendar date.
- Idle days: today minus the last-activity date, in days. An issue is
  stale when idle days are N or more.
- Order: oldest last activity first, then `id`.

## Output

Text, when some are stale:

```text
Stale issues: 2 with no activity for 30 days or more (today 2026-12-01)
ID  STATUS       IDLE  LAST ACTIVITY  TITLE
 4  open           45  2026-10-17     Export is slow
12  in_progress    30  2026-11-01     Tidy the CLI help
```

The ID column is right-aligned to the widest id (at least 2), STATUS is
11 wide, IDLE is right-aligned in 4, LAST ACTIVITY is 13 wide, columns
are separated by two spaces, and the title is not cut. When none are
stale: `No stale issues (30 days or more, today 2026-12-01).`

With `--json`:

```json
{
  "today": "2026-12-01",
  "days": 30,
  "issues": [
    { "id": 4, "title": "Export is slow", "status": "open",
      "last_activity": "2026-10-17", "idle_days": 45 }
  ],
  "count": 1
}
```

Output is UTF-8 with LF line endings, as the other commands write it.

## Done when

- `npm run test:worker` passes, with new tests in
  `worker/tests/test_stale_report.py`, and `ruff check worker` is clean.
- `npm run checkpoint 14` passes check 3 (`checkpoints/14/
  accept_stale.py`, standard-library `unittest`).
- `worker/README.md` lists the command.
