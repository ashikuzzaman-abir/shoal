"""The permission rule, as a plain function: what the agent may call and
where. The scripted model passes every call through it; Chapter 19 hands
it to the SDK as can_use_tool. No SDK import.

A guard takes (tool, input) and returns {"behavior": "allow",
"updated_input": input} or {"behavior": "deny", "message": str}."""

from __future__ import annotations

import os
import re
from pathlib import Path

from .types import READ_TOOLS

_SECRET = re.compile(r"(^|/)(\.env(\..*)?|secrets\.local\.json)$")


def _inside(root: Path, path: str):
    abs_path = Path(path) if os.path.isabs(path) else root / path
    try:
        rel = abs_path.resolve().relative_to(root.resolve())
    except ValueError:
        return None
    return rel.as_posix()


def read_only_guard(root):
    root = Path(root)

    def guard(tool: str, tool_input: dict) -> dict:
        if tool not in READ_TOOLS:
            return {"behavior": "deny", "message": f"{tool} is not allowed here"}
        path = tool_input.get("file_path", tool_input.get("path"))
        if path is None:
            return {"behavior": "allow", "updated_input": tool_input}
        if not isinstance(path, str):
            return {"behavior": "deny", "message": "the path must be a string"}
        rel = _inside(root, path)
        if rel is None:
            return {
                "behavior": "deny",
                "message": f"{path} is outside the repository",
            }
        if _SECRET.search(rel) or re.match(r"data/.*\.db", rel):
            return {"behavior": "deny", "message": f"{rel} is not readable"}
        return {"behavior": "allow", "updated_input": tool_input}

    return guard
