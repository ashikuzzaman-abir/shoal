"""The Agent SDK options for shoal-explain, as a plain dict whose keys are
ClaudeAgentOptions fields. Read-only by design: docs/specs/explain.md,
"The options". No SDK import.

build_options(model, cwd, max_turns=None, max_budget_usd=None) -> dict"""

from __future__ import annotations


def build_options(model, cwd, max_turns=None, max_budget_usd=None) -> dict:
    raise NotImplementedError(
        'not built yet: see docs/specs/explain.md, "The options"'
    )
