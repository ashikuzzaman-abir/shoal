"""Layer 5: reproduction as a plan from fixed templates. You write this module;
see docs/specs/triage.md, "The layers" (5) and "Details the checkpoint reads"."""

from __future__ import annotations


def plan_reproduction(request, env=None) -> dict:
    raise NotImplementedError(
        'not built yet: see docs/specs/triage.md, "The layers", item 5'
    )


def request_for_issue(issue_id: int, title=None) -> dict:
    raise NotImplementedError(
        'not built yet: see docs/specs/triage.md, "The layers", item 5'
    )


def plan_for_issue(issue_id: int, title=None, env=None) -> dict:
    raise NotImplementedError(
        'not built yet: see docs/specs/triage.md, "The layers", item 5'
    )


def run_plan(plan: dict, root, runner=None) -> dict:
    raise NotImplementedError(
        'not built yet: see docs/specs/triage.md, "The layers", item 5'
    )
