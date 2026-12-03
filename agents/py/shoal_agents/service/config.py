"""Paths, limits and the settings file of the triage service. Provided; no
SDK import and no model id (docs/specs/triage-service.md)."""

from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path

STATE_DIR = Path("data") / "triage"
CONFIG_FILE = Path("config") / "triage-service.json"
DB_NAME = "service.db"
LOG_NAME = "log.jsonl"
GOOD_FIRST_FIX = "good-first-fix"
DEFAULT_PORT = 8090
LOOPBACK = "127.0.0.1"
MAX_BODY = 1024 * 1024

DEFAULTS = {
    "daily_cap_usd": 0.5,
    "max_attempts": 3,
    "backoff_seconds": [60, 300],
    "tolerance_seconds": 300,
    "gate": ["node", "--test", "fixtures/triage/gff-task/plural.check.mjs"],
    "protected_paths": ["fixtures/triage/gff-task/plural.check.mjs"],
    "max_patch_bytes": 20000,
}


def load_config(root, path=None) -> dict:
    """The defaults, overridden by the keys of the settings file."""
    file = Path(path) if path else Path(root) / CONFIG_FILE
    config = dict(DEFAULTS)
    if file.is_file():
        data = json.loads(file.read_text("utf-8"))
        config.update({k: v for k, v in data.items() if k in DEFAULTS})
    return config


def parse_time(text: str) -> datetime:
    """An ISO 8601 time with a Z (or an offset) as an aware UTC datetime."""
    value = datetime.fromisoformat(text.replace("Z", "+00:00"))
    if value.tzinfo is None:
        raise ValueError(f"time needs a Z or an offset: {text}")
    return value.astimezone(timezone.utc)


def format_time(when: datetime) -> str:
    """2026-12-04T09:00:00.000Z, the form that sorts as text."""
    when = when.astimezone(timezone.utc)
    return when.strftime("%Y-%m-%dT%H:%M:%S.") + f"{when.microsecond // 1000:03d}Z"
