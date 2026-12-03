"""Builds the user prompt for one issue. The issue is data from outside:
docs/specs/explain.md, "The prompt", says where it goes. No SDK import."""

from __future__ import annotations


def build_prompt(issue: dict) -> str:
    raise NotImplementedError(
        'not built yet: see docs/specs/explain.md, "The prompt"'
    )
