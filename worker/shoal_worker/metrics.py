"""Weekly metrics: what was opened, closed and still open, by ISO week."""

from __future__ import annotations

import sqlite3
import statistics
from datetime import date, datetime, timedelta, timezone
from typing import Dict, List, Optional

from .db import parse_timestamp


def week_start(day: date) -> date:
    """The Monday of the ISO week that contains the given day."""
    return day - timedelta(days=day.weekday())


def week_label(start: date) -> str:
    """ISO week label for a Monday, such as 2026-W48."""
    iso_year, iso_week, _ = start.isocalendar()
    return f"{iso_year}-W{iso_week:02d}"


def _midnight(day: date) -> datetime:
    return datetime(day.year, day.month, day.day, tzinfo=timezone.utc)


def compute_weekly_metrics(
    conn: sqlite3.Connection, today: date, weeks: int
) -> List[Dict[str, object]]:
    """Metrics for the last `weeks` ISO weeks, oldest first.

    The last week is the one that contains `today`. A week runs from
    Monday 00:00 UTC up to, but not including, the next Monday.
    """
    rows = conn.execute("SELECT created_at, closed_at FROM issues").fetchall()
    issues = [
        (
            parse_timestamp(created),
            parse_timestamp(closed) if closed else None,
        )
        for created, closed in rows
    ]

    this_monday = week_start(today)
    result: List[Dict[str, object]] = []
    for back in range(weeks - 1, -1, -1):
        start_day = this_monday - timedelta(weeks=back)
        start = _midnight(start_day)
        end = start + timedelta(days=7)

        opened = 0
        closed_count = 0
        open_at_end = 0
        hours: List[float] = []
        for created, closed in issues:
            if start <= created < end:
                opened += 1
            if closed is not None and start <= closed < end:
                closed_count += 1
                spent = (closed - created).total_seconds() / 3600
                hours.append(max(spent, 0.0))
            if created < end and (closed is None or closed >= end):
                open_at_end += 1

        median: Optional[float] = None
        if hours:
            median = round(statistics.median(hours), 1)
        result.append(
            {
                "week": week_label(start_day),
                "start": start_day.isoformat(),
                "opened": opened,
                "closed": closed_count,
                "median_hours_to_close": median,
                "open_at_end": open_at_end,
            }
        )
    return result


def format_table(weeks: List[Dict[str, object]]) -> str:
    """An aligned text table of the weekly rows."""
    headers = ["week", "start", "opened", "closed", "median_h", "open_at_end"]
    body = []
    for row in weeks:
        median = row["median_hours_to_close"]
        body.append(
            [
                str(row["week"]),
                str(row["start"]),
                str(row["opened"]),
                str(row["closed"]),
                "-" if median is None else f"{median:.1f}",
                str(row["open_at_end"]),
            ]
        )
    widths = [
        max(len(headers[i]), *(len(line[i]) for line in body))
        if body
        else len(headers[i])
        for i in range(len(headers))
    ]
    lines = []
    for line in [headers] + body:
        cells = [
            cell.ljust(widths[i]) if i < 2 else cell.rjust(widths[i])
            for i, cell in enumerate(line)
        ]
        lines.append("  ".join(cells).rstrip())
    return "\n".join(lines) + "\n"
