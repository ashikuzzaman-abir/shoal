"""The two JSON Schemas in agents/schemas/, shared by both languages."""

from __future__ import annotations

import json
from pathlib import Path

_DIR = Path(__file__).resolve().parents[2] / "schemas"


def _load(name: str) -> dict:
    return json.loads((_DIR / name).read_text("utf-8"))


# What the model must return. Simple keywords only: it goes to the SDK's
# output_format.
ANSWER_SCHEMA = _load("explain-answer.schema.json")

# What shoal-explain returns.
RESULT_SCHEMA = _load("explain-result.schema.json")

# What shoal-triage queues for a person to approve (Chapter 19).
PROPOSAL_SCHEMA = _load("triage-proposal.schema.json")

# What shoal-evals writes for a variant (Chapter 20).
EVAL_REPORT_SCHEMA = _load("eval-report.schema.json")
