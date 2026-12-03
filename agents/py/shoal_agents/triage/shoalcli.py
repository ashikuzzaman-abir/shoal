"""How shoal-triage starts other programs: the `shoal` command line and the
Python worker, always as a list of arguments and never through a shell."""

from __future__ import annotations

import shutil
import sys
from pathlib import Path


def shoal_command(root) -> list:
    """The shoal CLI of this checkout (what `npm link` would install)."""
    node = shutil.which("node") or "node"
    return [node, str(Path(root) / "app" / "bin" / "shoal.mjs")]


def resolve_argv(root, argv: list) -> list:
    """Turns a template's symbolic first word into a real command: `shoal`
    is the CLI above and `python` is the interpreter running this code."""
    head, rest = argv[0], list(argv[1:])
    if head == "shoal":
        return shoal_command(root) + rest
    if head == "python":
        return [sys.executable] + rest
    return list(argv)
