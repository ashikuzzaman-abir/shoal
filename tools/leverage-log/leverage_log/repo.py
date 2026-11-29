"""Find which repository the user is working in."""
from __future__ import annotations

import os
import subprocess
from typing import Optional


def detect_repo(cwd: Optional[str] = None) -> Optional[str]:
    """Return the folder name of the git top level, or None.

    Runs `git rev-parse --show-toplevel` without a shell. Returns None
    when git is missing or the folder is not inside a repository.
    """
    try:
        result = subprocess.run(
            ["git", "rev-parse", "--show-toplevel"],
            cwd=cwd,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            encoding="utf-8",
            errors="replace",
            timeout=10,
        )
    except (OSError, subprocess.SubprocessError):
        return None
    if result.returncode != 0:
        return None
    top = result.stdout.strip().rstrip("/\\")
    return os.path.basename(top) or None
