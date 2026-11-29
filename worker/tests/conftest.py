"""Shared test setup: a throwaway database built from the real schema."""

from __future__ import annotations

import sqlite3
from pathlib import Path

import pytest

REPO_ROOT = Path(__file__).resolve().parents[2]
MIGRATIONS = REPO_ROOT / "migrations" / "applied"

ISSUE_DEFAULTS = {
    "title": "A title",
    "body": "",
    "status": "open",
    "due_date": None,
    "created_at": "2026-11-02T10:00:00.000Z",
    "updated_at": None,
    "closed_at": None,
}


def apply_schema(conn: sqlite3.Connection) -> None:
    """Run the released migrations in order, as the app does."""
    files = sorted(MIGRATIONS.glob("*.sql"))
    assert files, f"no migrations found in {MIGRATIONS}"
    for file in files:
        conn.executescript(file.read_text(encoding="utf-8"))


def insert_issue(conn: sqlite3.Connection, **fields) -> None:
    row = dict(ISSUE_DEFAULTS)
    row.update(fields)
    if row["updated_at"] is None:
        row["updated_at"] = row["closed_at"] or row["created_at"]
    conn.execute(
        "INSERT INTO issues (id, title, body, status, due_date, created_at,"
        " updated_at, closed_at) VALUES (:id, :title, :body, :status,"
        " :due_date, :created_at, :updated_at, :closed_at)",
        row,
    )


def insert_comment(conn: sqlite3.Connection, issue_id: int, text="Noted."):
    conn.execute(
        "INSERT INTO comments (issue_id, author, body, created_at)"
        " VALUES (?, 'Test', ?, '2026-11-03T09:00:00.000Z')",
        (issue_id, text),
    )


@pytest.fixture
def make_db(tmp_path):
    """Build a database file from a list of issue dicts.

    Each dict needs an id; other columns have defaults. A "comments" key
    gives the number of comments to attach.
    """

    def build(issues=(), name="shoal.db"):
        path = tmp_path / name
        conn = sqlite3.connect(path)
        apply_schema(conn)
        for issue in issues:
            fields = dict(issue)
            comments = fields.pop("comments", 0)
            insert_issue(conn, **fields)
            for _ in range(comments):
                insert_comment(conn, fields["id"])
        conn.commit()
        conn.close()
        return path

    return build
