# PR 1: Add a --since filter to the CSV export (SH-034)

Written for the Chapter 14 review drill; not captured from an agent
session.

## What it does

`shoal-worker export-csv` gains `--since YYYY-MM-DD`, as SH-034 asks: the
export keeps the issues created on or after that UTC day. It combines with
`--status`. A date that does not exist is a usage mistake (exit 2), using
the same date parser as `weekly-metrics --today`.

## Changes

- `worker/shoal_worker/cli.py`: the flag, passed to `fetch_rows`.
- `worker/shoal_worker/export_csv.py`: `fetch_rows` builds its `WHERE`
  from a list of conditions, so the status filter and the date filter
  combine with `AND`.
- `worker/tests/test_export_csv.py`: three tests (the day itself, the
  combination with `--status`, a bad date).

## Checks

`npm run test:worker` passes (47 tests). `ruff check worker` is clean.
