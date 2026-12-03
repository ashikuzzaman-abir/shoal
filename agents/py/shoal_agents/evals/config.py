"""Names, paths and limits of shoal-evals. No SDK import, no key."""

from __future__ import annotations

from pathlib import Path

VARIANTS = ("baseline", "v2")

DATASET = "fixtures/evals/triage-40.jsonl"
CALIBRATION = "fixtures/evals/judge-calibration.jsonl"
RECORDED = "fixtures/recorded/ch20"
REPORTS = "evals/reports"

# The checks a case can be graded on, in the order reports list them.
METRICS = (
    "exact_labels",
    "duplicate_correct",
    "blocked_as_expected",
    "schema_valid",
)

# The judge's scale (docs/specs/evals.md, "The rubric").
JUDGE_SCALE = (1, 4)

# Runs of each case in the repeat subset (the ten cases marked "repeat").
REPEATS = 3

# USD per million tokens, input and output, from
# https://platform.claude.com/docs/en/about-claude/pricing (checked on
# 2026-12-04). Used only to price the judge's calls: the agent's own runs
# carry their cost in the result message.
PRICES = {
    "claude-sonnet-5-5": (2.0, 10.0),
    "claude-haiku-5-5": (0.10, 0.50),
}

# A live run starts no new call once its cost reaches this (USD).
DEFAULT_MAX_COST_USD = 0.50


def price_usd(model: str, input_tokens: int, output_tokens: int) -> float:
    rate_in, rate_out = PRICES[model]
    return (input_tokens * rate_in + output_tokens * rate_out) / 1_000_000


def report_path(root, variant: str) -> Path:
    return Path(root) / REPORTS / f"{variant}.json"
