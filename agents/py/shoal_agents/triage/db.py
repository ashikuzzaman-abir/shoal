"""Reads the Shoal database, read-only, as the Chapter 3 worker does. The
agent never opens it any other way: a write through this connection fails."""

from __future__ import annotations

import os
import sqlite3
from pathlib import Path


class DatabaseNotFound(Exception):
    pass


def db_path(root, arg=None, env=None) -> Path:
    """--db, then SHOAL_DB, then data/shoal.db under the root."""
    env = os.environ if env is None else env
    if arg:
        return Path(arg)
    if env.get("SHOAL_DB"):
        return Path(env["SHOAL_DB"])
    return Path(root) / "data" / "shoal.db"


def open_readonly(path) -> sqlite3.Connection:
    path = Path(path)
    if not path.is_file():
        raise DatabaseNotFound(f"database not found: {path}")
    uri = path.resolve().as_uri() + "?mode=ro"
    conn = sqlite3.connect(uri, uri=True, timeout=5.0, check_same_thread=False)
    conn.execute("PRAGMA query_only = ON")
    return conn


def read_issue(conn, issue_id: int):
    row = conn.execute(
        "SELECT id, title, body, status, created_at FROM issues WHERE id = ?",
        (issue_id,),
    ).fetchone()
    if row is None:
        return None
    comments = conn.execute(
        "SELECT author, body FROM comments WHERE issue_id = ? ORDER BY id",
        (issue_id,),
    ).fetchall()
    labels = conn.execute(
        "SELECT l.name FROM issue_labels il JOIN labels l ON l.id = il.label_id"
        " WHERE il.issue_id = ? ORDER BY l.name",
        (issue_id,),
    ).fetchall()
    return {
        "id": row[0],
        "title": row[1],
        "body": row[2],
        "status": row[3],
        "created_at": row[4],
        "labels": [r[0] for r in labels],
        "comments": [{"author": a, "body": b} for a, b in comments],
    }


def older_issues(conn, issue_id: int) -> list:
    """(id, title, body) of every issue before this one."""
    rows = conn.execute(
        "SELECT id, title, body FROM issues WHERE id < ? ORDER BY id",
        (issue_id,),
    ).fetchall()
    return [(r[0], r[1], r[2]) for r in rows]


def issue_count(conn) -> int:
    return conn.execute("SELECT COUNT(*) FROM issues").fetchone()[0]
