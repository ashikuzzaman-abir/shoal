"""The service's state: SQLite for jobs, costs and the kill switch, and a
JSON-lines log. Everything stored or logged is redacted first."""

from __future__ import annotations

import json
import re
import sqlite3
from pathlib import Path

from .config import DB_NAME, LOG_NAME

SCHEMA = """
CREATE TABLE IF NOT EXISTS jobs (
  id INTEGER PRIMARY KEY, delivery_id TEXT NOT NULL UNIQUE,
  issue_id INTEGER NOT NULL, event TEXT NOT NULL, status TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0, next_attempt_at TEXT,
  outcome TEXT, last_error TEXT,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS costs (
  job_id INTEGER NOT NULL, day TEXT NOT NULL, usd REAL NOT NULL);
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
"""
CANARY = re.compile(r"shoal-canary-[A-Za-z0-9_-]*")


def redact(text: str) -> str:
    return CANARY.sub("[removed]", text)


def open_store(state) -> sqlite3.Connection:
    Path(state).mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(str(Path(state) / DB_NAME), timeout=5)
    db.row_factory = sqlite3.Row
    db.executescript(SCHEMA)
    return db


def log(state, now: str, trace_id: str, step: str, **fields) -> None:
    line = {"ts": now, "trace_id": trace_id, "step": step, **fields}
    text = redact(json.dumps(line, ensure_ascii=False))
    with open(Path(state) / LOG_NAME, "a", encoding="utf-8", newline="\n") as out:
        out.write(text + "\n")


def kill_is_on(db) -> bool:
    row = db.execute("SELECT value FROM meta WHERE key = 'kill'").fetchone()
    return row is not None and row["value"] == "on"


def set_kill(db, on: bool) -> None:
    if on:
        db.execute("INSERT OR REPLACE INTO meta VALUES ('kill', 'on')")
    else:
        db.execute("DELETE FROM meta WHERE key = 'kill'")
    db.commit()


def add_job(db, delivery_id, issue_id, event, now) -> int:
    """The new job's number, or 0 when the delivery id was seen before."""
    cur = db.execute(
        "INSERT OR IGNORE INTO jobs (delivery_id, issue_id, event, status, "
        "created_at, updated_at) VALUES (?, ?, ?, 'queued', ?, ?)",
        (delivery_id, issue_id, event, now, now),
    )
    db.commit()
    return cur.lastrowid if cur.rowcount else 0


def next_job(db, now: str):
    return db.execute(
        "SELECT * FROM jobs WHERE status = 'queued' OR (status = 'retry' "
        "AND next_attempt_at <= ?) ORDER BY id LIMIT 1",
        (now,),
    ).fetchone()


def update_job(db, job_id, now, **fields) -> None:
    fields["updated_at"] = now
    names = ", ".join(f"{k} = ?" for k in fields)
    db.execute(f"UPDATE jobs SET {names} WHERE id = ?", (*fields.values(), job_id))
    db.commit()


def add_cost(db, job_id, now: str, usd: float) -> None:
    if usd:
        db.execute("INSERT INTO costs VALUES (?, ?, ?)", (job_id, now[:10], usd))
        db.commit()


def cost_today(db, now: str) -> float:
    row = db.execute(
        "SELECT COALESCE(SUM(usd), 0) AS total FROM costs WHERE day = ?",
        (now[:10],),
    ).fetchone()
    return round(row["total"], 6)


def job_counts(db) -> dict:
    counts = {"queued": 0, "retry": 0, "done": 0, "dead": 0}
    for row in db.execute("SELECT status, COUNT(*) AS n FROM jobs GROUP BY 1"):
        counts[row["status"]] = row["n"]
    return counts
