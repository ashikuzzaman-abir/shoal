"""The prompt variants. `baseline` is the Chapter 19 prompt unchanged. `v2`
is one controlled change: the same prompt followed by what each label
means, taken from config/triage-labels.json. Nothing else differs, so a
difference between the two reports is the change and the model's noise."""

from __future__ import annotations

import json
from pathlib import Path

from ..triage.prompt import build_prompt


def label_meanings(root) -> list:
    path = Path(root) / "config" / "triage-labels.json"
    data = json.loads(path.read_text("utf-8"))
    return [(e["name"], e["meaning"]) for e in data["labels"]]


def prompt_fn(root, variant: str):
    """A function (issue, vocabulary) -> prompt for the variant."""
    if variant == "baseline":
        return build_prompt
    if variant == "v2":
        meanings = label_meanings(root)

        def v2(issue, vocabulary):
            lines = ["", "What the labels mean:"]
            lines += [f"- {name}: {meaning}" for name, meaning in meanings]
            return build_prompt(issue, vocabulary) + "\n" + "\n".join(lines)

        return v2
    raise ValueError(f"unknown variant {variant}")
