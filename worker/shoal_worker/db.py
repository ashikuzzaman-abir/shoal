"""Finding and opening the Shoal database, read-only."""

from __future__ import annotations

import os
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional


class DatabaseNotFound(Exception):
    """The database file does not exist."""


def repo_root() -> Path:
    """The repository root, found from this file (worker/shoal_worker/)."""
    return Path(__file__).resolve().parents[2]


def resolve_db_path(arg: Optional[str] = None) -> Path:
    """Pick the database path: --db, then SHOAL_DB, then data/shoal.db."""
    if arg:
        return Path(arg)
    from_env = os.environ.get("SHOAL_DB")
    if from_env:
        return Path(from_env)
    return repo_root() / "data" / "shoal.db"


def open_readonly(path: Path) -> sqlite3.Connection:
    """Open the database so that no write can happen through it."""
    if not path.is_file():
        raise DatabaseNotFound(
            f"database not found: {path} (run npm run seed first)"
        )
    uri = path.resolve().as_uri() + "?mode=ro"
    conn = sqlite3.connect(uri, uri=True, timeout=5.0)
    conn.execute("PRAGMA query_only = ON")
    return conn


def parse_timestamp(text: str) -> datetime:
    """Parse an ISO 8601 string such as 2026-11-29T09:12:03.000Z into UTC.

    Python 3.9 and 3.10 reject a trailing Z, so it is swapped for +00:00.
    A value with no offset at all is taken to be UTC.
    """
    if text.endswith("Z"):
        text = text[:-1] + "+00:00"
    moment = datetime.fromisoformat(text)
    if moment.tzinfo is None:
        return moment.replace(tzinfo=timezone.utc)
    return moment.astimezone(timezone.utc)
