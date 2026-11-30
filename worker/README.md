# Shoal worker

A small reporting worker for Shoal, written in Python with the standard
library only (Python 3.9 or newer). It reads the same SQLite file the app
uses and never writes to it. Three commands: a CSV export, weekly metrics
and a stale-issue report.

## Run it

From the repository root:

```text
npm run worker -- export-csv
npm run worker -- weekly-metrics
npm run worker -- stale-report
```

`npm run worker` starts `python -m shoal_worker` through `scripts/py.mjs`,
which finds a suitable Python on Windows, macOS and Linux. Seed the database
first with `npm run seed` if `data/shoal.db` does not exist yet.

## Which database

In order: `--db PATH`, then the `SHOAL_DB` environment variable, then
`data/shoal.db` under the repository root. The file is opened read-only. If
it is missing, the worker prints an error and exits with status 1.

## export-csv

```text
npm run worker -- export-csv [--db PATH] [--out FILE] [--status LIST]
```

Writes one row per issue, ordered by id, as UTF-8 with LF line endings and
no byte order mark. The columns are:

```text
id,title,status,due_date,created_at,updated_at,closed_at,comment_count
```

The header row is always written, even when there are no issues. Empty
values (a missing due date, an issue that is not closed) are empty cells.

`--status` takes a comma-separated list of exact names: `open`,
`in_progress`, `closed`. There is no `all` and no case folding. Without it,
every issue is exported. Without `--out` the CSV goes to standard output;
with `--out FILE` it is written to the file and the worker prints
`Wrote N rows to FILE.` on standard error.

## weekly-metrics

```text
npm run worker -- weekly-metrics [--db PATH] [--weeks N] [--today DATE] [--json]
```

Shows the last N ISO weeks (default 8), ending with the week that contains
today in UTC. A week starts on Monday at 00:00 UTC and is labelled like
`2026-W48`. For each week:

| Column | Meaning |
|---|---|
| `opened` | issues created during the week |
| `closed` | issues whose `closed_at` falls in the week |
| `median_h` | median hours from creation to close for those closed issues, one decimal; `-` when none |
| `open_at_end` | issues created before the week ended and not yet closed by then |

`--today YYYY-MM-DD` pins the date, which is useful for repeatable output.
`--json` prints the same rows as JSON, with `median_hours_to_close` as a
number or `null`.

## Tests

```text
npm run test:worker
```

The tests use pytest and build a throwaway database from the real files in
`migrations/applied/`, so the worker is always checked against the schema the
app creates. They never touch `data/shoal.db`. `npm run test:worker` uses
whichever Python `scripts/py.mjs` finds, so pytest must be installed there.
The quick way is to install the pinned development tools for your Python:

```text
python -m pip install --user -r worker/requirements-dev.txt
```

A virtual environment keeps them out of your system Python. If
`worker/.venv` exists, `scripts/py.mjs` uses its interpreter first:

```text
python -m venv worker/.venv
worker/.venv/bin/python -m pip install -r worker/requirements-dev.txt
```

On Windows the interpreter is `worker\.venv\Scripts\python.exe`. With the
virtual environment in place, `npm run test:worker` uses it, and so does
`python -m ruff check worker` when you run it with that interpreter.

## Exit codes

| Code | Meaning |
|---|---|
| 0 | success |
| 1 | runtime error (missing database, unwritable output file) |
| 2 | usage error (unknown option, bad status name, bad date) |

## stale-report

```text
npm run worker -- stale-report [--db PATH] [--days N] [--today D] [--json]
```

Lists the open and in-progress issues with no activity for `--days` days or
more (default 30), oldest first. Last activity is the latest of the issue's
`updated_at` and its comments' `created_at`, as a UTC date. `--today` sets
the UTC date to count from. `--days` must be a whole number from 1 to 3650;
anything else exits with status 2. `--json` prints `today`, `days`, the
issues (with `last_activity` and `idle_days`) and `count`.
