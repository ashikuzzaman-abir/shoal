"""Layer 2: the can_use_tool rule, deny by default. You write this module; see
docs/specs/triage.md, "The layers" (2) and "Details the checkpoint reads"."""

from __future__ import annotations


def make_guard(ctx):
    """Returns guard(tool, tool_input) -> allow or deny."""
    raise NotImplementedError(
        'not built yet: see docs/specs/triage.md, "The layers", item 2'
    )
