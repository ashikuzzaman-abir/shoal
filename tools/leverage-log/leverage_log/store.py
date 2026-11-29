"""Reading and writing log.jsonl.

One JSON object per line. Appends are a single write in append mode.
Updates rewrite the whole file through a temporary file and os.replace,
so a crash never leaves a half-written log. Lines that cannot be read are
kept byte for byte and reported once.
"""
from __future__ import annotations

import json
import os
import secrets
import sys
import time
from pathlib import Path
from typing import Any, Dict, List, Optional

from .errors import LeverageError

SCHEMA = 1
LOG_NAME = "log.jsonl"
TMP_NAME = "log.jsonl.tmp"

Record = Dict[str, Any]


def log_dir() -> Path:
    """LEVERAGE_DIR if set, else ~/.leverage. Never inside a repo."""
    custom = os.environ.get("LEVERAGE_DIR")
    if custom:
        return Path(custom).expanduser()
    return Path.home() / ".leverage"


def log_path() -> Path:
    return log_dir() / LOG_NAME


def new_record(
    entry_id: str,
    task: str,
    repo: str,
    tier: str,
    mode: str,
    estimate_min: float,
    started_at: str,
    tool_version: str,
) -> Record:
    """A running entry. Key order here is the order written to disk."""
    return {
        "schema": SCHEMA,
        "id": entry_id,
        "task": task,
        "repo": repo,
        "tier": tier,
        "mode": mode,
        "estimate_min": estimate_min,
        "started_at": started_at,
        "stopped_at": None,
        "elapsed_min": None,
        "perceived_speedup": None,
        "measured_speedup": None,
        "interventions": None,
        "review_min": None,
        "verification": [],
        "explain_without_looking": None,
        "defects": [],
        "cost": None,
        "tool_version": tool_version,
    }


def encode(record: Record) -> bytes:
    return json.dumps(record, ensure_ascii=False).encode("utf-8")


class Line:
    """One line of the file: the raw bytes, and the record if readable."""

    def __init__(self, number: int, raw: Optional[bytes],
                 record: Optional[Record]) -> None:
        self.number = number
        self.raw = raw
        self.record = record

    def set_record(self, record: Record) -> None:
        """Replace the record; the line is serialised on the next save."""
        self.record = record
        self.raw = None

    def to_bytes(self) -> bytes:
        if self.raw is not None:
            return self.raw
        assert self.record is not None
        return encode(self.record)


class Store:
    def __init__(self, path: Optional[Path] = None) -> None:
        self.path = Path(path) if path else log_path()

    def load(self) -> List[Line]:
        """Read every line. Warns once on stderr per unreadable line."""
        try:
            data = self.path.read_bytes()
        except FileNotFoundError:
            return []
        chunks = data.split(b"\n")
        if chunks and chunks[-1] == b"":
            chunks.pop()
        lines: List[Line] = []
        for number, raw in enumerate(chunks, 1):
            text = raw.strip()
            if not text:
                lines.append(Line(number, raw, None))
                continue
            record = self._parse(text)
            if record is None:
                print(
                    "leverage: skipping unreadable line %d in %s"
                    % (number, self.path),
                    file=sys.stderr,
                )
            lines.append(Line(number, raw, record))
        return lines

    @staticmethod
    def _parse(text: bytes) -> Optional[Record]:
        try:
            value = json.loads(text.decode("utf-8"))
        except ValueError:
            return None
        return value if isinstance(value, dict) else None

    def append(self, record: Record) -> None:
        """Add one line with a single write in append mode."""
        self.path.parent.mkdir(parents=True, exist_ok=True)
        payload = encode(record) + b"\n"
        if self._needs_newline():
            payload = b"\n" + payload
        flags = os.O_WRONLY | os.O_APPEND | os.O_CREAT
        flags |= getattr(os, "O_BINARY", 0)
        fd = os.open(str(self.path), flags, 0o644)
        try:
            os.write(fd, payload)
            os.fsync(fd)
        finally:
            os.close(fd)

    def _needs_newline(self) -> bool:
        try:
            with open(str(self.path), "rb") as handle:
                handle.seek(0, os.SEEK_END)
                if handle.tell() == 0:
                    return False
                handle.seek(-1, os.SEEK_END)
                return handle.read(1) != b"\n"
        except FileNotFoundError:
            return False

    def save(self, lines: List[Line]) -> None:
        """Rewrite the whole file atomically."""
        self.path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.path.with_name(TMP_NAME)
        body = b"".join(line.to_bytes() + b"\n" for line in lines)
        with open(str(tmp), "wb") as handle:
            handle.write(body)
            handle.flush()
            os.fsync(handle.fileno())
        self._replace(tmp)

    def _replace(self, tmp: Path) -> None:
        # On Windows another process can hold the file for a moment.
        for attempt in range(6):
            try:
                os.replace(str(tmp), str(self.path))
                return
            except PermissionError:
                if attempt == 5:
                    raise
                time.sleep(0.05)


def records(lines: List[Line]) -> List[Record]:
    return [line.record for line in lines if line.record is not None]


def new_id(lines: List[Line]) -> str:
    taken = {r.get("id") for r in records(lines)}
    while True:
        candidate = secrets.token_hex(3)
        if candidate not in taken:
            return candidate


def is_running(record: Record) -> bool:
    return record.get("stopped_at") is None


def resolve(lines: List[Line], prefix: str) -> Line:
    """Find a line by id or by any unambiguous prefix of its id."""
    needle = prefix.strip().lower()
    if not needle:
        raise LeverageError("an id is required")
    candidates = [
        line for line in lines
        if line.record is not None
        and isinstance(line.record.get("id"), str)
    ]
    for line in candidates:
        if line.record["id"] == needle:
            return line
    matches = [c for c in candidates if c.record["id"].startswith(needle)]
    if not matches:
        raise LeverageError("no entry with id %s" % prefix)
    if len(matches) > 1:
        ids = ", ".join(m.record["id"] for m in matches)
        raise LeverageError(
            "id prefix %s is ambiguous (%s)" % (prefix, ids)
        )
    return matches[0]
