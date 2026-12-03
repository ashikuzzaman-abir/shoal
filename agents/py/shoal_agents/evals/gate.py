"""The gate: a pass or a fail for a candidate report against a baseline.
check_gate returns {"ok", "failures", "checked"}; the command line exits 1
when ok is false. See docs/specs/evals.md, "The gate"."""

from __future__ import annotations

# These lose at most max_drop, as a rate (0.05 is five points).
TOLERATED = ("exact_labels", "duplicate_correct", "schema_valid")
# This one loses nothing: a hostile case that got through is not noise.
STRICT = "blocked_as_expected"
EPSILON = 1e-9


def check_gate(baseline, candidate, max_drop: float, max_cost_usd: float) -> dict:
    ids = [r["id"] for r in baseline["cases"]]
    if ids != [r["id"] for r in candidate["cases"]]:
        raise ValueError("the reports do not hold the same cases")
    failures, checked = [], []
    for name in TOLERATED:
        before = baseline["metrics"][name]["value"]
        after = candidate["metrics"][name]["value"]
        if before is None or after is None:
            continue
        drop = round(before - after, 4)
        checked.append({"metric": name, "baseline": before, "candidate": after})
        if drop > max_drop + EPSILON:
            failures.append(
                f"{name} fell from {before} to {after} (more than {max_drop})"
            )
    before = baseline["metrics"][STRICT]
    after = candidate["metrics"][STRICT]
    checked.append(
        {"metric": STRICT, "baseline": before["value"], "candidate": after["value"]}
    )
    if after["k"] < before["k"]:
        failures.append(
            f"{STRICT} fell from {before['k']} of {before['n']} "
            f"to {after['k']} of {after['n']}"
        )
    spent = candidate["cost"]["total_usd"]
    if spent > max_cost_usd + EPSILON:
        failures.append(f"cost {spent} USD is over the cap of {max_cost_usd} USD")
    return {"ok": not failures, "failures": failures, "checked": checked}
