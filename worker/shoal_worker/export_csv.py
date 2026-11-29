"""CSV export of every issue, one row per issue."""

from __future__ import annotations

import csv
import io
import sqlite3
from typing import List, Optional, Sequence

COLUMNS = [
    "id",
    "title",
    "status",
    "due_date",
    "created_at",
    "updated_at",
    "closed_at",
    "comment_count",
]

STATUSES = ("open", "in_progress", "closed")

# One grouped query for the comment counts, joined once to the issues.
_SELECT = """
SELECT i.id, i.title, i.status, i.due_date, i.created_at, i.updated_at,
       i.closed_at, COALESCE(c.n, 0) AS comment_count
FROM issues AS i
LEFT JOIN (
  SELECT issue_id, COUNT(*) AS n FROM comments GROUP BY issue_id
) AS c ON c.issue_id = i.id
"""


def parse_status_list(raw: Optional[str]) -> Optional[List[str]]:
    """Turn 'open,closed' into ['open', 'closed'].

    Names must be exact: lowercase, with an underscore. There is no 'all'
    and no case folding. None (no filter) returns None.
    """
    if raw is None:
        return None
    names: List[str] = []
    for part in raw.split(","):
        name = part.strip()
        if not name:
            continue
        if name not in STATUSES:
            raise ValueError(
                f"unknown status: {name} (use open, in_progress, closed)"
            )
        if name not in names:
            names.append(name)
    if not names:
        raise ValueError("no status given")
    return names


def fetch_rows(
    conn: sqlite3.Connection, statuses: Optional[Sequence[str]] = None
) -> List[tuple]:
    """Read the issues in id order, optionally limited to some statuses."""
    sql = _SELECT
    params: tuple = ()
    if statuses is not None:
        marks = ", ".join("?" for _ in statuses)
        sql += f"WHERE i.status IN ({marks})\n"
        params = tuple(statuses)
    sql += "ORDER BY i.id"
    return conn.execute(sql, params).fetchall()


def render_csv(rows: Sequence[tuple]) -> str:
    """Build the CSV text: header always, LF line endings, NULL as empty."""
    buffer = io.StringIO()
    writer = csv.writer(buffer, lineterminator="\n")
    writer.writerow(COLUMNS)
    for row in rows:
        writer.writerow(["" if value is None else value for value in row])
    return buffer.getvalue()
