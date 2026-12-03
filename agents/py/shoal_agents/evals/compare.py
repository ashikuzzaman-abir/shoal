"""Compares two reports of the same cases. It lists what changed and
returns no verdict: whether a change is an improvement is for a person to
say, with the repeats' range and n in view. See docs/specs/evals.md, "The
comparison"."""

from __future__ import annotations

from .config import METRICS


def _side(row) -> dict:
    return {
        "status": row["status"],
        "labels": row["labels"],
        "duplicate_of": row["duplicate_of"],
    }


def compare_reports(a, b) -> dict:
    ids_a = [r["id"] for r in a["cases"]]
    ids_b = [r["id"] for r in b["cases"]]
    if ids_a != ids_b:
        raise ValueError("the reports do not hold the same cases")
    metrics = []
    for name in METRICS:
        ma, mb = a["metrics"][name], b["metrics"][name]
        delta = (
            round(mb["value"] - ma["value"], 4)
            if ma["value"] is not None and mb["value"] is not None
            else None
        )
        metrics.append({"metric": name, "a": ma, "b": mb, "delta": delta})
    fixed, broke = [], []
    for name in METRICS:
        for row_a, row_b in zip(a["cases"], b["cases"]):
            was, now = row_a[name], row_b[name]
            if was is None or now is None or was == now:
                continue
            flip = {
                "case": row_a["id"],
                "issue_id": row_a["issue_id"],
                "category": row_a["category"],
                "metric": name,
                "a": _side(row_a),
                "b": _side(row_b),
            }
            (fixed if now else broke).append(flip)
    return {
        "a": a["variant"],
        "b": b["variant"],
        "n": len(ids_a),
        "metrics": metrics,
        "flips": {"fixed": fixed, "broke": broke},
    }
