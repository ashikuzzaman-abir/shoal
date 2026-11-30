"""Command line entry point: python -m shoal_worker <command>."""

from __future__ import annotations

import argparse
import json
import sqlite3
import sys
from datetime import date, datetime, timezone
from typing import List, Optional

from . import __version__
from .db import DatabaseNotFound, open_readonly, resolve_db_path
from .export_csv import fetch_rows, parse_status_list, render_csv
from .metrics import compute_weekly_metrics, format_table
from .stale_report import DEFAULT_DAYS, MAX_DAYS, find_stale, format_report

PROG = "shoal-worker"
MAX_WEEKS = 520


def utc_today() -> date:
    return datetime.now(timezone.utc).date()


def _calendar_date(text: str) -> date:
    try:
        return date.fromisoformat(text)
    except ValueError:
        raise argparse.ArgumentTypeError(
            f"not a date in YYYY-MM-DD form: {text}"
        ) from None


def _week_count(text: str) -> int:
    try:
        value = int(text)
    except ValueError:
        value = 0
    if not 1 <= value <= MAX_WEEKS:
        raise argparse.ArgumentTypeError(
            f"must be a whole number from 1 to {MAX_WEEKS}: {text}"
        )
    return value


def _day_window(text: str) -> int:
    try:
        value = int(text)
    except ValueError:
        value = 0
    if not 1 <= value <= MAX_DAYS:
        raise argparse.ArgumentTypeError(
            f"must be a whole number from 1 to {MAX_DAYS}: {text}"
        )
    return value


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog=PROG, description="Reporting worker for Shoal."
    )
    parser.add_argument(
        "--version", action="version", version=f"{PROG} {__version__}"
    )
    commands = parser.add_subparsers(dest="command", required=True)

    db_help = "path to shoal.db (default: SHOAL_DB, then data/shoal.db)"

    export = commands.add_parser("export-csv", help="write every issue as CSV")
    export.add_argument("--db", help=db_help)
    export.add_argument("--out", help="write to this file instead of stdout")
    export.add_argument(
        "--status",
        help="comma-separated exact statuses: open, in_progress, closed",
    )

    metrics = commands.add_parser(
        "weekly-metrics", help="opened, closed and open issues per ISO week"
    )
    metrics.add_argument("--db", help=db_help)
    metrics.add_argument(
        "--weeks", type=_week_count, default=8, help="weeks to show (8)"
    )
    metrics.add_argument(
        "--today",
        type=_calendar_date,
        help="treat this UTC date as today (YYYY-MM-DD)",
    )
    metrics.add_argument(
        "--json", action="store_true", help="print JSON instead of a table"
    )

    stale = commands.add_parser(
        "stale-report", help="open issues with no activity for N days"
    )
    stale.add_argument("--db", help=db_help)
    stale.add_argument(
        "--days",
        type=_day_window,
        default=DEFAULT_DAYS,
        help=f"idle days that make an issue stale ({DEFAULT_DAYS})",
    )
    stale.add_argument(
        "--today",
        type=_calendar_date,
        help="treat this UTC date as today (YYYY-MM-DD)",
    )
    stale.add_argument(
        "--json", action="store_true", help="print JSON instead of a table"
    )
    return parser


def _write_stdout(text: str) -> None:
    """Write text as UTF-8 with LF endings, whatever the platform."""
    stream = getattr(sys.stdout, "buffer", None)
    if stream is None:
        sys.stdout.write(text)
    else:
        stream.write(text.encode("utf-8"))
    sys.stdout.flush()


def _run_export(
    args: argparse.Namespace,
    conn: sqlite3.Connection,
    statuses: Optional[List[str]],
) -> None:
    rows = fetch_rows(conn, statuses)
    text = render_csv(rows)
    if args.out:
        with open(args.out, "w", encoding="utf-8", newline="") as handle:
            handle.write(text)
        print(f"Wrote {len(rows)} rows to {args.out}.", file=sys.stderr)
    else:
        _write_stdout(text)


def _run_metrics(args: argparse.Namespace, conn: sqlite3.Connection) -> None:
    today = args.today or utc_today()
    weeks = compute_weekly_metrics(conn, today, args.weeks)
    if args.json:
        _write_stdout(json.dumps({"weeks": weeks}, indent=2) + "\n")
    else:
        _write_stdout(format_table(weeks))


def _run_stale(args: argparse.Namespace, conn: sqlite3.Connection) -> None:
    today = args.today or utc_today()
    issues = find_stale(conn, today, args.days)
    if args.json:
        report = {
            "today": today.isoformat(),
            "days": args.days,
            "issues": issues,
            "count": len(issues),
        }
        _write_stdout(json.dumps(report, indent=2) + "\n")
    else:
        _write_stdout(format_report(issues, today, args.days))


def main(argv: Optional[List[str]] = None) -> int:
    parser = build_parser()
    try:
        args = parser.parse_args(argv)
        statuses = None
        if args.command == "export-csv":
            try:
                statuses = parse_status_list(args.status)
            except ValueError as err:
                parser.error(str(err))
    except SystemExit as stop:
        return stop.code if isinstance(stop.code, int) else 1

    try:
        conn = open_readonly(resolve_db_path(args.db))
        try:
            if args.command == "export-csv":
                _run_export(args, conn, statuses)
            elif args.command == "stale-report":
                _run_stale(args, conn)
            else:
                _run_metrics(args, conn)
        finally:
            conn.close()
    except DatabaseNotFound as err:
        print(f"{PROG}: {err}", file=sys.stderr)
        return 1
    except (sqlite3.Error, OSError) as err:
        print(f"{PROG}: {err}", file=sys.stderr)
        return 1
    return 0
