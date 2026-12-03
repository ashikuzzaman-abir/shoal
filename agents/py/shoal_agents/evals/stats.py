"""One helper the report uses everywhere: a rate with its counts."""

from __future__ import annotations


def rate(k: int, n: int) -> dict:
    """{"k", "n", "value"}: k of n, and k / n to four places (None when n
    is 0, because no case can be graded and no rate exists)."""
    return {"k": k, "n": n, "value": round(k / n, 4) if n else None}
