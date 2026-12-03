"""Layer 1: the SDK options as a plain dict. You write this module; see
docs/specs/triage.md, "The layers" (1) and "Details the checkpoint reads"."""

from __future__ import annotations


def build_options(model, cwd, max_turns=None, max_budget_usd=None) -> dict:
    raise NotImplementedError(
        'not built yet: see docs/specs/triage.md, "The layers", item 1'
    )
