"""The pending queue: proposals wait here for a person.

    data/triage/pending/<issue-id>.json   queued by shoal-triage
    data/triage/applied/<issue-id>.json   written by approve, once

A pending file holds {"proposal", "candidates", "repro", "queued_by"}.
Nothing outside data/triage is ever written by the agent."""

from __future__ import annotations

import json
import os
from pathlib import Path

PENDING = "pending"
APPLIED = "applied"


def _dir(triage_dir, kind: str) -> Path:
    return Path(triage_dir) / kind


def pending_path(triage_dir, issue_id: int) -> Path:
    return _dir(triage_dir, PENDING) / f"{int(issue_id)}.json"


def applied_path(triage_dir, issue_id: int) -> Path:
    return _dir(triage_dir, APPLIED) / f"{int(issue_id)}.json"


def _write(path: Path, data: dict) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(data, indent=2, ensure_ascii=False) + "\n"
    temporary = path.with_name(path.name + ".tmp")
    temporary.write_text(text, encoding="utf-8", newline="\n")
    os.replace(temporary, path)
    return path


def enqueue(triage_dir, record: dict) -> Path:
    """Writes pending/<id>.json for record["proposal"]["issue_id"]."""
    return _write(pending_path(triage_dir, record["proposal"]["issue_id"]), record)


def load_pending(triage_dir, issue_id: int):
    path = pending_path(triage_dir, issue_id)
    if not path.is_file():
        return None
    return json.loads(path.read_text("utf-8"))


def list_pending(triage_dir) -> list:
    folder = _dir(triage_dir, PENDING)
    if not folder.is_dir():
        return []
    return sorted(int(p.stem) for p in folder.glob("*.json") if p.stem.isdigit())


def is_applied(triage_dir, issue_id: int) -> bool:
    return applied_path(triage_dir, issue_id).is_file()


def mark_applied(triage_dir, issue_id: int, record: dict) -> Path:
    """Writes applied/<id>.json and removes pending/<id>.json."""
    path = _write(applied_path(triage_dir, issue_id), record)
    pending = pending_path(triage_dir, issue_id)
    if pending.is_file():
        pending.unlink()
    return path
