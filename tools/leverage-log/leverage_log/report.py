"""The report: medians and ranges per (tier, mode) group.

Design rules, deliberately strict:
- groups are never combined, and no single headline figure is produced;
- every group shows how many entries stand behind it;
- a group with fewer than 10 entries carries a warning.
"""
from __future__ import annotations

import statistics
from typing import Any, Dict, List, Optional, Sequence, Tuple

from .prompts import MODES, TIERS
from .store import Record, is_running

MIN_SAMPLE = 10
WARNING = "n < 10: treat these as anecdotes, not results."

Stat = Optional[Dict[str, float]]


def _num(value: Any) -> Optional[float]:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    return float(value)


def stat(values: Sequence[Optional[float]]) -> Stat:
    """Median, minimum, maximum and count of the values that exist."""
    found = [v for v in values if v is not None]
    if not found:
        return None
    return {
        "n": len(found),
        "median": round(statistics.median(found), 2),
        "min": round(min(found), 2),
        "max": round(max(found), 2),
    }


def _order(value: str, known: Tuple[str, ...]) -> Tuple[int, str]:
    if value in known:
        return (known.index(value), value)
    return (len(known), value)


def _gap(record: Record) -> Optional[float]:
    perceived = _num(record.get("perceived_speedup"))
    measured = _num(record.get("measured_speedup"))
    if perceived is None or measured is None:
        return None
    return perceived - measured


def _group(tier: str, mode: str, entries: List[Record]) -> Dict[str, Any]:
    explained = [
        e["explain_without_looking"]
        for e in entries
        if isinstance(e.get("explain_without_looking"), bool)
    ]
    defects = sum(
        len(e["defects"]) for e in entries if isinstance(e.get("defects"), list)
    )
    return {
        "tier": tier,
        "mode": mode,
        "n": len(entries),
        "elapsed_min": stat([_num(e.get("elapsed_min")) for e in entries]),
        "measured_speedup": stat(
            [_num(e.get("measured_speedup")) for e in entries]
        ),
        "perceived_speedup": stat(
            [_num(e.get("perceived_speedup")) for e in entries]
        ),
        "perception_gap": stat([_gap(e) for e in entries]),
        "interventions": stat([_num(e.get("interventions")) for e in entries]),
        "review_min": stat([_num(e.get("review_min")) for e in entries]),
        "explain_back": {"yes": sum(explained), "n": len(explained)},
        "defects_total": defects,
        "small_sample": len(entries) < MIN_SAMPLE,
    }


def build_report(
    entries: Sequence[Record],
    repo: Optional[str] = None,
    tier: Optional[str] = None,
    mode: Optional[str] = None,
    since: Optional[str] = None,
) -> Dict[str, Any]:
    """Filter the entries, then summarise each (tier, mode) group."""
    chosen = [
        e for e in entries
        if (repo is None or e.get("repo") == repo)
        and (tier is None or e.get("tier") == tier)
        and (mode is None or e.get("mode") == mode)
        and (since is None or str(e.get("started_at", ""))[:10] >= since)
    ]
    stopped = [e for e in chosen if not is_running(e)]
    running = [e for e in chosen if is_running(e)]
    buckets: Dict[Tuple[str, str], List[Record]] = {}
    for entry in stopped:
        key = (str(entry.get("tier")), str(entry.get("mode")))
        buckets.setdefault(key, []).append(entry)
    keys = sorted(
        buckets,
        key=lambda k: (_order(k[0], TIERS), _order(k[1], MODES)),
    )
    groups = [_group(k[0], k[1], buckets[k]) for k in keys]
    repos = sorted({str(e.get("repo")) for e in chosen})
    return {
        "scope": {
            "repo": repo,
            "repos": repos,
            "tier": tier,
            "mode": mode,
            "since": since,
        },
        "entries": {"stopped": len(stopped), "running": len(running)},
        "groups": groups,
        "warning": WARNING if any(g["small_sample"] for g in groups) else None,
    }


def _fmt(value: float, places: int) -> str:
    return "%.*f" % (places, value)


def _line(label: str, s: Stat, places: int, suffix: str = "") -> str:
    head = "  %-18s" % label
    if s is None:
        return head + "no data"
    median = _fmt(s["median"], places) + suffix
    low = _fmt(s["min"], places) + suffix
    high = _fmt(s["max"], places) + suffix
    return "%smedian %-8s range %s to %s" % (head, median, low, high)


def _median_only(label: str, s: Stat, places: int) -> str:
    head = "  %-18s" % label
    if s is None:
        return head + "no data"
    shown = _fmt(s["median"], places).rstrip("0").rstrip(".")
    return "%smedian %s" % (head, shown)


def render_text(report: Dict[str, Any]) -> str:
    scope = report["scope"]
    out = ["Leverage Log report"]
    if scope["repo"]:
        out.append("Scope: repo %s" % scope["repo"])
    else:
        out.append("Scope: all repos")
    if scope["repos"]:
        out.append("Repos included: %s" % ", ".join(scope["repos"]))
    filters = [
        "%s %s" % (name, scope[name])
        for name in ("tier", "mode", "since")
        if scope[name]
    ]
    if filters:
        out.append("Filters: %s" % ", ".join(filters))
    counts = report["entries"]
    out.append(
        "Entries: %d stopped, %d running (running entries are left out)"
        % (counts["stopped"], counts["running"])
    )
    groups = report["groups"]
    if not groups:
        out.append("")
        out.append("No stopped entries match.")
        return "\n".join(out) + "\n"
    all_small = all(g["small_sample"] for g in groups)
    for g in groups:
        out.append("")
        out.append("%s risk, %s: n = %d" % (g["tier"], g["mode"], g["n"]))
        out.append(_line("elapsed (min)", g["elapsed_min"], 1))
        out.append(_line("measured speedup", g["measured_speedup"], 2, "x"))
        out.append(_line("perceived speedup", g["perceived_speedup"], 2, "x"))
        gap = g["perception_gap"]
        if gap is None:
            out.append("  %-18sno data" % "perception gap")
        else:
            out.append(
                "  %-18smedian %+.2f (perceived minus measured)"
                % ("perception gap", gap["median"])
            )
        out.append(_median_only("interventions", g["interventions"], 1))
        out.append(_median_only("review (min)", g["review_min"], 1))
        eb = g["explain_back"]
        out.append("  %-18s%d/%d yes" % ("explain-back", eb["yes"], eb["n"]))
        out.append("  %-18s%d in total" % ("defects", g["defects_total"]))
        if g["small_sample"] and not all_small:
            out.append("  " + WARNING)
    out.append("")
    if all_small:
        out.append(WARNING)
    out.append("Groups are reported separately and never combined.")
    return "\n".join(out) + "\n"
