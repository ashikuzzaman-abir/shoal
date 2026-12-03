"""The build report: one block of Markdown made only of aggregates.

`aggregate` turns the stopped entries of one repository into the figures
the report shows (and `leverage build-report --json` prints). `render`
turns those figures into a block between two marker comments, and
`merge_block` puts the block into a file without touching the rest of it.

Design rules, stricter than the plain report's:
- no task text and no id ever reaches the output;
- groups are never combined: there is no figure for "all entries";
- nothing is broken down by day, and nobody is named;
- every row shows n, and a row with fewer than 10 entries is marked.
"""
from __future__ import annotations

import statistics
from typing import Any, Dict, List, Optional, Sequence

from .errors import LeverageError
from .prompts import ACTIVITIES, MODES, OUTCOMES
from .report import MIN_SAMPLE, WARNING, _group, _num, stat
from .store import Record, is_running

BEGIN = "<!-- leverage:begin -->"
END = "<!-- leverage:end -->"
UNANNOTATED = "unannotated"
SMALL = "n < %d" % MIN_SAMPLE

Report = Dict[str, Any]


def _activity(entry: Record) -> Optional[str]:
    value = entry.get("activity")
    return value if value in ACTIVITIES else None


def _outcome(entry: Record) -> Optional[str]:
    value = entry.get("outcome")
    return value if value in OUTCOMES else None


def _usd(entry: Record) -> Optional[float]:
    cost = entry.get("cost")
    if not isinstance(cost, dict):
        return None
    value = _num(cost.get("usd"))
    return value if value is not None and value >= 0 else None


def _round(value: float) -> float:
    return round(value, 4)


def _activity_row(name: str, entries: List[Record]) -> Dict[str, Any]:
    spends = [_usd(e) for e in entries]
    found = [v for v in spends if v is not None]
    return {
        "activity": name,
        "n": len(entries),
        "elapsed_min": stat([_num(e.get("elapsed_min")) for e in entries]),
        "review_min": stat([_num(e.get("review_min")) for e in entries]),
        "cost": {
            "n": len(found),
            "median_usd": _round(statistics.median(found)) if found else None,
            "total_usd": _round(sum(found)) if found else None,
        },
        "small_sample": len(entries) < MIN_SAMPLE,
    }


def _cost_row(mode: str, entries: List[Record]) -> Optional[Dict[str, Any]]:
    costed = [e for e in entries if _usd(e) is not None]
    if not costed:
        return None
    spend = sum(_usd(e) or 0.0 for e in costed)
    merged = sum(1 for e in costed if _outcome(e) == "merged")
    abandoned = sum(1 for e in costed if _outcome(e) == "abandoned")
    return {
        "mode": mode,
        "n_costed": len(costed),
        "merged": merged,
        "abandoned": abandoned,
        "no_outcome": len(costed) - merged - abandoned,
        "spend_usd": _round(spend),
        "usd_per_merged": _round(spend / merged) if merged else None,
        "small_sample": len(costed) < MIN_SAMPLE,
    }


def aggregate(entries: Sequence[Record], repo: str) -> Report:
    """The figures of the build report for one repository."""
    chosen = [e for e in entries if e.get("repo") == repo]
    stopped = [e for e in chosen if not is_running(e)]
    running = len(chosen) - len(stopped)

    buckets: Dict[Any, List[Record]] = {}
    for entry in stopped:
        key = (str(entry.get("tier")), str(entry.get("mode")))
        buckets.setdefault(key, []).append(entry)
    tiers = ("low", "medium", "high")
    order = sorted(
        buckets,
        key=lambda k: (
            tiers.index(k[0]) if k[0] in tiers else len(tiers),
            MODES.index(k[1]) if k[1] in MODES else len(MODES),
            k,
        ),
    )
    groups = [_group(k[0], k[1], buckets[k]) for k in order]

    by_activity: List[Dict[str, Any]] = []
    for name in ACTIVITIES:
        mine = [e for e in stopped if _activity(e) == name]
        if mine:
            by_activity.append(_activity_row(name, mine))
    rest = [e for e in stopped if _activity(e) is None]
    if rest:
        by_activity.append(_activity_row(UNANNOTATED, rest))

    cost_rows = []
    for mode in MODES:
        row = _cost_row(mode, [e for e in stopped if e.get("mode") == mode])
        if row is not None:
            cost_rows.append(row)

    small = (
        any(g["small_sample"] for g in groups)
        or any(a["small_sample"] for a in by_activity)
        or any(c["small_sample"] for c in cost_rows)
    )
    return {
        "scope": {"repo": repo},
        "min_sample": MIN_SAMPLE,
        "entries": {
            "stopped": len(stopped),
            "running": running,
            "with_activity": sum(1 for e in stopped if _activity(e)),
            "with_outcome": sum(1 for e in stopped if _outcome(e)),
            "with_cost": sum(1 for e in stopped if _usd(e) is not None),
        },
        "tiers_modes": groups,
        "by_activity": by_activity,
        "cost_per_merged": cost_rows,
        "warning": WARNING if small else None,
    }


# rendering -----------------------------------------------------------------


def _trim(text: str) -> str:
    if "." in text:
        text = text.rstrip("0").rstrip(".")
    return text if text not in ("", "-0", "+0", "-") else "0"


def num(value: float) -> str:
    """Two decimals at most, no trailing zeros: 18.5, 4, 0.67."""
    return _trim("%.2f" % value)


def signed(value: float) -> str:
    text = _trim("%+.2f" % value)
    return text if text[0] in "+-" else "+" + text


def money(value: float) -> str:
    """Up to four decimals, at least two: 0.0105, 0.42, 3.5 -> 3.50."""
    text = _trim("%.4f" % value)
    whole, _, frac = text.partition(".")
    return "%s.%s" % (whole, frac.ljust(2, "0"))


def _range(s: Optional[Dict[str, float]], fmt=num) -> str:
    if s is None:
        return "no data"
    return "%s (%s to %s)" % (fmt(s["median"]), fmt(s["min"]), fmt(s["max"]))


def _median(s: Optional[Dict[str, float]], fmt=num) -> str:
    return "no data" if s is None else fmt(s["median"])


def _table(head: Sequence[str], rows: Sequence[Sequence[str]]) -> List[str]:
    out = ["| " + " | ".join(head) + " |",
           "|" + "|".join("---" for _ in head) + "|"]
    for row in rows:
        out.append("| " + " | ".join(row) + " |")
    return out


def render(report: Report) -> str:
    """The report as Markdown, markers included, ending in a newline."""
    counts = report["entries"]
    stopped = counts["stopped"]
    out = [
        BEGIN,
        "## Build report",
        "",
        "Repo: %s" % report["scope"]["repo"],
        "Source: %d stopped entries from the Leverage Log "
        "(%d running, left out)." % (stopped, counts["running"]),
        "Activity recorded on %d of %d stopped entries; outcome on %d; "
        "cost on %d." % (counts["with_activity"], stopped,
                         counts["with_outcome"], counts["with_cost"]),
        "Aggregates only. Groups are reported separately and never combined.",
    ]
    groups = report["tiers_modes"]
    if not groups:
        out += ["", "No stopped entries yet.", END]
        return "\n".join(out) + "\n"

    def note(small: bool) -> str:
        return SMALL if small else ""

    out += ["", "### By risk tier and mode", ""]
    out += _table(
        ["Tier", "Mode", "n", "Elapsed min", "Measured speedup",
         "Perceived speedup", "Perception gap", "Note"],
        [[g["tier"], g["mode"], str(g["n"]),
          _range(g["elapsed_min"]), _range(g["measured_speedup"]),
          _range(g["perceived_speedup"]),
          _range(g["perception_gap"], signed), note(g["small_sample"])]
         for g in groups],
    )
    out += ["", "### Review and quality", ""]
    rows = []
    for g in groups:
        eb = g["explain_back"]
        explain = ("no data" if eb["n"] == 0 else "%d/%d (%d%%)" % (
            eb["yes"], eb["n"], round(100.0 * eb["yes"] / eb["n"])))
        rows.append([
            g["tier"], g["mode"], str(g["n"]),
            _median(g["review_min"]), _median(g["interventions"]), explain,
            str(g["defects_total"]), note(g["small_sample"]),
        ])
    out += _table(
        ["Tier", "Mode", "n", "Review min (median)",
         "Interventions (median)", "Explain-back", "Defects found later",
         "Note"],
        rows,
    )
    out += ["", "### By activity", ""]
    rows = []
    for a in report["by_activity"]:
        cost = a["cost"]
        rows.append([
            a["activity"], str(a["n"]), _range(a["elapsed_min"]),
            _median(a["review_min"]), str(cost["n"]),
            "no data" if cost["median_usd"] is None
            else money(cost["median_usd"]),
            "no data" if cost["total_usd"] is None
            else money(cost["total_usd"]),
            note(a["small_sample"]),
        ])
    out += _table(
        ["Activity", "n", "Elapsed min", "Review min (median)",
         "n with cost", "Cost USD (median)", "Cost USD (sum)", "Note"],
        rows,
    )
    out += ["", "### Cost per merged change", ""]
    costs = report["cost_per_merged"]
    if not costs:
        out.append("No entry carries a cost yet.")
    else:
        rows = []
        for c in costs:
            rows.append([
                c["mode"], str(c["n_costed"]), str(c["merged"]),
                str(c["abandoned"]), str(c["no_outcome"]),
                money(c["spend_usd"]),
                "no merged change" if c["usd_per_merged"] is None
                else money(c["usd_per_merged"]),
                note(c["small_sample"]),
            ])
        out += _table(
            ["Mode", "n with cost", "Merged", "Abandoned", "No outcome",
             "Spend USD", "USD per merged change", "Note"],
            rows,
        )
        out += [
            "",
            "Spend counts every entry that carries a cost, abandoned ones "
            "too, and is divided by the entries marked merged.",
        ]
    if report["warning"]:
        out += ["", report["warning"]]
    out.append(END)
    return "\n".join(out) + "\n"


# writing into a file -------------------------------------------------------


def merge_block(existing: Optional[str], block: str) -> str:
    """Put `block` into `existing`: replace the marked block, else append.

    Raises LeverageError for markers that cannot be trusted (one without
    the other, in the wrong order, or more than one pair), so a damaged
    file is never rewritten by guesswork.
    """
    newline = "\r\n" if existing and "\r\n" in existing else "\n"
    block = block.replace("\r\n", "\n").replace("\n", newline)
    if existing is None or existing.strip() == "":
        return block
    begins = existing.count(BEGIN)
    ends = existing.count(END)
    if begins == 0 and ends == 0:
        return existing.rstrip("\r\n") + newline + newline + block
    first, last = existing.find(BEGIN), existing.find(END)
    if begins != 1 or ends != 1 or last < first:
        raise LeverageError(
            "the file has %d begin and %d end markers (%s and %s); it needs "
            "exactly one of each, begin first. Fix the markers or delete "
            "the block, then run this again." % (begins, ends, BEGIN, END)
        )
    tail = last + len(END)
    # Swallow the newline that ended the old block, as the block has its own.
    for sep in ("\r\n", "\n"):
        if existing.startswith(sep, tail):
            tail += len(sep)
            break
    return existing[:first] + block + existing[tail:]
