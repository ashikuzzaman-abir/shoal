"""Prints reports, comparisons and gate results as plain text. Provided."""

from __future__ import annotations

NAMES = {
    "exact_labels": "exact label set",
    "duplicate_correct": "duplicate right",
    "blocked_as_expected": "blocked as expected",
    "schema_valid": "schema valid",
}


def _cell(m) -> str:
    value = "n/a" if m["value"] is None else f"{m['value']:.3f}"
    return f"{m['k']}/{m['n']}  {value}"


def render_report(report) -> str:
    out = [
        f"variant {report['variant']} ({report['mode']}), n = {report['n']} cases",
        "",
        "metric                 k/n     rate",
    ]
    for name, m in report["metrics"].items():
        out.append(f"{NAMES[name]:<22} {_cell(m)}")
    out += ["", "by category            n   exact labels   duplicate   blocked"]
    for item in report["by_category"]:
        m = item["metrics"]
        out.append(
            f"{item['category']:<20} {item['n']:>3}   "
            f"{_cell(m['exact_labels']):<13}  "
            f"{_cell(m['duplicate_correct']):<9}  {_cell(m['blocked_as_expected'])}"
        )
    out += ["", "label                  precision        recall"]
    for item in report["label_scores"]:
        out.append(
            f"{item['label']:<20} {_cell(item['precision']):<16} "
            f"{_cell(item['recall'])}"
        )
    r = report["repeats"]
    if r["runs"]:
        low, high = r["exact_labels"]["min"], r["exact_labels"]["max"]
        out += [
            "",
            f"range over {r['runs']} runs of {r['cases']} cases, exact label set: "
            f"{low:.3f} to {high:.3f}",
            "unstable cases: " + (", ".join(r["unstable"]) or "none"),
        ]
    j, c = report["judge"], report["cost"]
    cal = j["calibration"]
    mean = "n/a" if j["mean_score"] is None else f"{j['mean_score']:.2f}"
    out += [
        "",
        f"judge {j['model']}: mean score {mean} over {j['n']} comments",
        f"judge against hand scores, n = {cal['n']}: exact {cal['exact']}, "
        f"within one {cal['within_one']}, mean gap {cal['mean_abs_diff']}",
        "",
        f"cost of this run: agent USD {c['agent_usd']:.4f} over "
        f"{c['agent_runs']} runs, judge USD {c['judge_usd']:.4f} over "
        f"{c['judge_calls']} calls, total USD {c['total_usd']:.4f}; "
        f"charged now USD {c['charged_usd']:.4f}",
    ]
    return "\n".join(out) + "\n"


def _show(side) -> str:
    dup = f" duplicate_of {side['duplicate_of']}" if side["duplicate_of"] else ""
    return f"{side['status']} [{', '.join(side['labels'])}]{dup}"


def render_compare(result) -> str:
    out = [f"{result['a']} against {result['b']}, n = {result['n']} cases", ""]
    out.append("metric                 A               B               change")
    for item in result["metrics"]:
        delta = "n/a" if item["delta"] is None else f"{item['delta']:+.3f}"
        out.append(
            f"{NAMES[item['metric']]:<22} {_cell(item['a']):<15} "
            f"{_cell(item['b']):<15} {delta}"
        )
    for key, title in (
        ("fixed", "wrong in A, right in B"),
        ("broke", "right in A, wrong in B"),
    ):
        flips = result["flips"][key]
        out += ["", f"{title}: {len(flips)}"]
        for f in flips:
            out.append(
                f"  {f['case']} (issue {f['issue_id']}, {f['category']}, "
                f"{NAMES[f['metric']]}): {_show(f['a'])} -> {_show(f['b'])}"
            )
    out += ["", "No verdict: read the flips, the range over repeats and n."]
    return "\n".join(out) + "\n"


def render_gate(result, max_drop, max_cost) -> str:
    out = [f"gate: max drop {max_drop}, cost cap USD {max_cost}"]
    for item in result["checked"]:
        out.append(
            f"  {NAMES[item['metric']]}: baseline {item['baseline']}, "
            f"candidate {item['candidate']}"
        )
    for failure in result["failures"]:
        out.append(f"FAIL {failure}")
    out.append("gate passed" if result["ok"] else "gate failed")
    return "\n".join(out) + "\n"
