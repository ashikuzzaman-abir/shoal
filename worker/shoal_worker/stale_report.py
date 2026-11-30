"""The stale-issue report: open work nobody has touched for N days."""

from __future__ import annotations

import sqlite3
from datetime import date
from typing import Dict, List

from .db import parse_timestamp

DEFAULT_DAYS = 30
MAX_DAYS = 3650

# The latest comment per issue, in one grouped query joined once.
_SELECT = """
SELECT i.id, i.title, i.status, i.updated_at, c.latest
FROM issues AS i
LEFT JOIN (
  SELECT issue_id, MAX(created_at) AS latest FROM comments GROUP BY issue_id
) AS c ON c.issue_id = i.id
WHERE i.status IN ('open', 'in_progress')
"""


def find_stale(conn: sqlite3.Connection, today: date, days: int) -> List[Dict]:
    """Open and in-progress issues idle for `days` or more, oldest first.

    Last activity is the latest of the issue's updated_at and its
    comments' created_at, as a UTC calendar date.
    """
    stale = []
    for issue_id, title, status, updated_at, latest in conn.execute(_SELECT):
        last = parse_timestamp(updated_at).date()
        if latest is not None:
            last = max(last, parse_timestamp(latest).date())
        idle = (today - last).days
        if idle >= days:
            stale.append(
                {
                    "id": issue_id,
                    "title": title,
                    "status": status,
                    "last_activity": last.isoformat(),
                    "idle_days": idle,
                }
            )
    stale.sort(key=lambda item: (item["last_activity"], item["id"]))
    return stale


def format_report(issues: List[Dict], today: date, days: int) -> str:
    """The text report, ending with a newline."""
    if not issues:
        return (
            f"No stale issues ({days} days or more, today {today.isoformat()}).\n"
        )
    id_width = max(2, *(len(str(item["id"])) for item in issues))

    def row(ident: str, status: str, idle: str, last: str, title: str) -> str:
        cells = [
            ident.rjust(id_width),
            status.ljust(11),
            idle.rjust(4),
            last.ljust(13),
            title,
        ]
        return "  ".join(cells)

    lines = [
        f"Stale issues: {len(issues)} with no activity for {days} days or more"
        f" (today {today.isoformat()})",
        row("ID", "STATUS", "IDLE", "LAST ACTIVITY", "TITLE"),
    ]
    for item in issues:
        lines.append(
            row(
                str(item["id"]),
                item["status"],
                str(item["idle_days"]),
                item["last_activity"],
                item["title"],
            )
        )
    return "\n".join(lines) + "\n"
