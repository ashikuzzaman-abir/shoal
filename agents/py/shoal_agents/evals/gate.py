"""The gate: pass or fail for a candidate report against a baseline. You
write this module; see docs/specs/evals.md, "The gate"."""

from __future__ import annotations


def check_gate(baseline, candidate, max_drop: float, max_cost_usd: float) -> dict:
    raise NotImplementedError('not built yet: see docs/specs/evals.md, "The gate"')
