"""The report: what a run found, with the counts behind every number.
build_report(data) takes what runner.py collected and returns a dict that
matches agents/schemas/eval-report.schema.json. See docs/specs/evals.md,
"The report"."""

from __future__ import annotations

from ..triage.config import load_vocabulary
from .config import METRICS
from .graders import grade_case, label_tallies
from .stats import rate


def _row(case, result, judge):
    proposal = result.get("proposal")
    score = judge["scores"].get(case["id"])
    return {
        "id": case["id"],
        "issue_id": case["issue_id"],
        "category": case["category"],
        "status": result["status"],
        "labels": sorted(proposal["labels"]) if proposal else [],
        "duplicate_of": proposal["duplicate_of"] if proposal else None,
        **grade_case(case, result),
        "judge_score": score["score"] if score else None,
    }


def _metrics(rows) -> dict:
    out = {}
    for name in METRICS:
        graded = [r[name] for r in rows if r[name] is not None]
        out[name] = rate(sum(1 for g in graded if g), len(graded))
    return out


def _calibration(items) -> dict:
    done = [i for i in items if i["judge_score"] is not None]
    gaps = [abs(i["judge_score"] - i["hand_score"]) for i in done]
    return {
        "n": len(done),
        "exact": sum(1 for g in gaps if g == 0),
        "within_one": sum(1 for g in gaps if g <= 1),
        "mean_abs_diff": round(sum(gaps) / len(gaps), 3) if gaps else None,
    }


def build_report(data, root) -> dict:
    cases = data["cases"]
    runs = data["runs"]
    judge = data["judge"]
    rows = [_row(c, runs[c["id"]][0], judge) for c in cases]

    pairs = [(c, runs[c["id"]][0]) for c in cases]
    tallies = label_tallies(pairs, load_vocabulary(root))
    label_scores = [
        {
            "label": label,
            "precision": rate(t["tp"], t["proposed"]),
            "recall": rate(t["tp"], t["expected"]),
        }
        for label, t in tallies.items()
    ]

    by_category = []
    for category in sorted({r["category"] for r in rows}):
        part = [r for r in rows if r["category"] == category]
        by_category.append(
            {"category": category, "n": len(part), "metrics": _metrics(part)}
        )

    subset = [c for c in cases if c.get("repeat")]
    n_runs = min((len(runs[c["id"]]) for c in subset), default=0)
    values = []
    for index in range(n_runs):
        graded = [
            grade_case(c, runs[c["id"]][index])["exact_labels"] for c in subset
        ]
        values.append(rate(sum(1 for g in graded if g), len(graded))["value"])
    unstable = []
    for c in subset:
        sets = {
            tuple(sorted((r.get("proposal") or {}).get("labels", [])))
            for r in runs[c["id"]][:n_runs]
        }
        if len(sets) > 1:
            unstable.append(c["id"])

    scored = [s["score"] for cid, s in judge["scores"].items() if cid in runs]
    calls = len(scored) + sum(
        1 for i in judge["calibration"] if i["judge_score"] is not None
    )
    judge_usd = sum(
        s["cost_usd"] for cid, s in judge["scores"].items() if cid in runs
    )
    judge_usd += sum(i["cost_usd"] for i in judge["calibration"])
    agent_runs = [r for results in runs.values() for r in results]
    agent_usd = sum((r.get("run") or {}).get("cost_usd") or 0.0 for r in agent_runs)
    total = agent_usd + judge_usd

    return {
        "version": 1,
        "variant": data["variant"],
        "mode": data["mode"],
        "n": len(cases),
        "metrics": _metrics(rows),
        "label_scores": label_scores,
        "by_category": by_category,
        "repeats": {
            "cases": len(subset),
            "runs": n_runs,
            "exact_labels": {
                "values": values,
                "min": min(values) if values else None,
                "max": max(values) if values else None,
            },
            "unstable": unstable,
        },
        "judge": {
            "model": judge["model"],
            "n": len(scored),
            "mean_score": round(sum(scored) / len(scored), 3) if scored else None,
            "calibration": _calibration(judge["calibration"]),
        },
        "cost": {
            "agent_usd": round(agent_usd, 6),
            "judge_usd": round(judge_usd, 6),
            "total_usd": round(total, 6),
            "agent_runs": len(agent_runs),
            "judge_calls": calls,
            "charged_usd": 0.0 if data["mode"] == "replay" else round(total, 6),
        },
        "cases": rows,
    }
