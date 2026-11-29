"""UTC time helpers. Nothing here reads or prints local time."""
from __future__ import annotations

import datetime as dt

ISO_FORMAT = "%Y-%m-%dT%H:%M:%SZ"


def utcnow() -> dt.datetime:
    """The current time in UTC, whole seconds. Tests patch this."""
    now = dt.datetime.now(dt.timezone.utc)
    return now.replace(microsecond=0)


def to_iso(moment: dt.datetime) -> str:
    return moment.astimezone(dt.timezone.utc).strftime(ISO_FORMAT)


def parse_iso(text: str) -> dt.datetime:
    """Parse an ISO 8601 timestamp into an aware UTC datetime.

    Accepts a trailing Z, an explicit offset, a bare date, or no zone at
    all (which is read as UTC). Raises ValueError otherwise.
    """
    value = text.strip()
    if value[-1:] in ("Z", "z"):
        value = value[:-1] + "+00:00"
    try:
        moment = dt.datetime.fromisoformat(value)
    except ValueError:
        raise ValueError(
            "expected a time like 2026-11-29T09:00:00Z, got %r" % text
        )
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=dt.timezone.utc)
    moment = moment.astimezone(dt.timezone.utc)
    return moment.replace(microsecond=0)


def parse_date(text: str) -> str:
    """Validate YYYY-MM-DD and return it unchanged."""
    try:
        dt.datetime.strptime(text.strip(), "%Y-%m-%d")
    except ValueError:
        raise ValueError("expected a date like 2026-11-01, got %r" % text)
    return text.strip()


def minutes_between(start: dt.datetime, end: dt.datetime) -> float:
    return (end - start).total_seconds() / 60.0
