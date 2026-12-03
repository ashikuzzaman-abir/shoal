"""Shapes shared by every module. Messages and results are plain dicts.

The wire shape is the stream-json one: what `claude -p --output-format
stream-json` prints, what the TypeScript SDK yields, and what the
recordings hold. wire.py turns the Python SDK's objects into it.

An answer (what the model returns):
    {"summary": str, "likely_files": [{"path": str, "reason": str}],
     "reproduction_steps": [str], "confidence": "low"|"medium"|"high"}

A result (what shoal-explain returns) is an answer plus
    "issue_id": int, "status": "ok"|"incomplete"|"aborted",
    "cost": {"usd": float|None, "input_tokens": int,
             "output_tokens": int, "turns": int}, and "reason" (not ok).
"""

from __future__ import annotations

from typing import Any, Dict

READ_TOOLS = ("Read", "Grep", "Glob")

WireMessage = Dict[str, Any]
Answer = Dict[str, Any]
ExplainResult = Dict[str, Any]
ExplainOptions = Dict[str, Any]
