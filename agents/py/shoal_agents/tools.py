"""Read-only handlers for Read, Grep and Glob, for the scripted model. The
live run uses the SDK's own tools; these have the same names and inputs.
Each handler takes the tool input and returns (text, is_error)."""

from __future__ import annotations

import os
import re
from pathlib import Path

_SKIP = {"node_modules", ".git", "data", "test-results", "__pycache__"}
_TEXT = re.compile(r"\.(ts|mjs|js|json|md|py|sql|ya?ml|html|css)$")
_MAX_CHARS = 4000


def _files(root: Path, base: Path) -> list:
    out = []
    for dirpath, dirnames, filenames in os.walk(base):
        dirnames[:] = sorted(d for d in dirnames if d not in _SKIP)
        for name in sorted(filenames):
            rel = Path(dirpath, name).relative_to(root)
            out.append(rel.as_posix())
    return sorted(out)


def _glob_to_regex(pattern: str):
    out = ""
    i = 0
    while i < len(pattern):
        c = pattern[i]
        if c == "*" and pattern[i + 1 : i + 2] == "*":
            i += 2 if pattern[i + 2 : i + 3] == "/" else 1
            out += "(?:.*/)?"
        elif c == "*":
            out += "[^/]*"
        elif c == "?":
            out += "[^/]"
        else:
            out += re.escape(c)
        i += 1
    return re.compile(f"^{out}$")


def read_only_tools(root):
    root = Path(root)

    def under(value) -> Path:
        if isinstance(value, str) and value != "":
            p = Path(value)
            return p if p.is_absolute() else root / p
        return root

    def read(tool_input):
        try:
            text = under(tool_input.get("file_path")).read_text("utf-8")
        except (OSError, ValueError):
            return f"File does not exist: {tool_input.get('file_path')}", True
        return text[:_MAX_CHARS], False

    def glob(tool_input):
        pattern = str(tool_input.get("pattern", ""))
        if pattern == "":
            return "Glob needs a pattern", True
        regex = _glob_to_regex(pattern)
        base = under(tool_input.get("path"))
        found = []
        for rel in _files(root, base):
            inner = (root / rel).relative_to(base).as_posix()
            if regex.search(inner):
                found.append(inner)
        return "\n".join(found[:100]) or "No files found", False

    def grep(tool_input):
        try:
            regex = re.compile(str(tool_input.get("pattern", "")))
        except re.error:
            return "Grep: the pattern is not a valid regular expression", True
        hits = []
        for rel in _files(root, under(tool_input.get("path"))):
            if not _TEXT.search(rel) or len(hits) >= 50:
                continue
            text = (root / rel).read_text("utf-8", errors="replace")
            for number, line in enumerate(text.split("\n"), start=1):
                if regex.search(line) and len(hits) < 50:
                    hits.append(f"{rel}:{number}:{line}")
        return "\n".join(hits) or "No matches found", False

    return {"Read": read, "Glob": glob, "Grep": grep}
