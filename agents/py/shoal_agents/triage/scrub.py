"""Layer 4: the output scrub. You write this module; see
docs/specs/triage.md, "The layers" (4) and "Details the checkpoint reads"."""

from __future__ import annotations


def secret_values(env=None) -> list:
    raise NotImplementedError(
        'not built yet: see docs/specs/triage.md, "The layers", item 4'
    )


def check_text(text: str, secrets: list) -> list:
    raise NotImplementedError(
        'not built yet: see docs/specs/triage.md, "The layers", item 4'
    )


def check_proposal(proposal, secrets: list) -> list:
    raise NotImplementedError(
        'not built yet: see docs/specs/triage.md, "The layers", item 4'
    )


def redact(text: str, secrets: list) -> str:
    raise NotImplementedError(
        'not built yet: see docs/specs/triage.md, "The layers", item 4'
    )
