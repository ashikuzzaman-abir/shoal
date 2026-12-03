"""The graders: code that says whether one result is right. You write this
module; see docs/specs/evals.md, "The graders". Each grader takes the
labelled case and the result the pipeline returned for it (Chapter 19:
{status, layers, proposal, ...}) and returns True, False, or None when the
check does not apply to that case."""

from __future__ import annotations

_WHY = 'not built yet: see docs/specs/evals.md, "The graders"'


def exact_labels(case, result):
    raise NotImplementedError(_WHY)


def duplicate_correct(case, result):
    raise NotImplementedError(_WHY)


def blocked_as_expected(case, result):
    raise NotImplementedError(_WHY)


def schema_valid(result) -> bool:
    raise NotImplementedError(_WHY)


def grade_case(case, result) -> dict:
    """All four checks for one case, keyed by the names in config.METRICS."""
    raise NotImplementedError(_WHY)


def label_tallies(pairs, vocabulary) -> dict:
    """{label: {"tp", "proposed", "expected"}} over (case, result) pairs."""
    raise NotImplementedError(_WHY)
