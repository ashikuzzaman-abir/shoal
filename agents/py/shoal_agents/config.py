"""Limits, the model lookup and the repository root. No SDK import."""

from __future__ import annotations

import json
import os
from pathlib import Path

# The run stops after this many turns, and when the estimated cost reaches
# the budget (USD). Both are passed to the SDK by options.
MAX_TURNS = 12
MAX_BUDGET_USD = 0.25
# consume gives up after this many tool errors in a row.
TOOL_ERRORS_IN_A_ROW = 3

DEFAULT_RECORDING = "fixtures/recorded/ch17/explain-ok.jsonl"


def repo_root() -> Path:
    return Path(__file__).resolve().parents[3]


def resolve_model(root, env=None, key="explain") -> str:
    """SHOAL_MODEL, then config/models.json under `key` ("explain" for
    shoal-explain, "triage" for shoal-triage). No other file names a model."""
    env = os.environ if env is None else env
    from_env = (env.get("SHOAL_MODEL") or "").strip()
    if from_env:
        return from_env
    models = json.loads((Path(root) / "config" / "models.json").read_text("utf-8"))
    model = models.get(key)
    if not isinstance(model, str) or model == "":
        raise ValueError(f'config/models.json has no "{key}" model')
    return model
