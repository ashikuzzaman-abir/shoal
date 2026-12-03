"""The report: what a run found, with the counts behind every number. You
write this module; see docs/specs/evals.md, "The report". build_report(data,
root) takes what runner.py collected and returns a dict that matches
agents/schemas/eval-report.schema.json. `stats.rate(k, n)` makes each
{"k", "n", "value"} pair."""

from __future__ import annotations


def build_report(data, root) -> dict:
    raise NotImplementedError(
        'not built yet: see docs/specs/evals.md, "The report"'
    )
