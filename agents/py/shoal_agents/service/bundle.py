"""The draft pull request bundle: a patch, a body and the gate's verdict,
produced in a temporary worktree and never in the reader's checkout."""

from __future__ import annotations

import json
import re
import shutil
import subprocess
import tempfile
from pathlib import Path

from .store import redact


def _run(argv, cwd, data=None, timeout=120):
    """(exit code, output text). Bytes in and out, so no newline is changed."""
    run = subprocess.run(
        argv, cwd=cwd, input=data, capture_output=True, timeout=timeout, shell=False
    )
    return run.returncode, (run.stdout + run.stderr).decode("utf-8", "replace")


def patch_paths(patch: str) -> list:
    """Every path a patch names, from every kind of header line. Git uses the
    ---/+++ and rename lines over the diff --git line, so all are read."""
    found = []
    for line in patch.splitlines():
        if line.startswith("diff --git "):
            found += re.findall(r"[ab]/(\S+)", line)
        elif line.startswith(("--- ", "+++ ")):
            name = line[4:].split(chr(9))[0].strip()
            if name != "/dev/null":
                found.append(re.sub(r"^[ab]/", "", name))
        elif re.match(r"(rename|copy) (from|to) ", line):
            found.append(line.split(" ", 2)[2].strip())
    return found


def patch_problems(patch: str, cfg: dict) -> list:
    problems = []
    if len(patch.encode("utf-8")) > cfg["max_patch_bytes"]:
        problems.append("patch too large")
    for path in patch_paths(patch):
        parts = path.replace("\\", "/").split("/")
        if path.startswith("/") or ".." in parts or parts[0] == ".git":
            problems.append(f"path outside the repository: {path}")
        elif path in cfg["protected_paths"]:
            problems.append(f"protected path: {path}")
    return problems


def run_gate(root, cfg, patch: str) -> dict:
    problems = patch_problems(patch, cfg)
    result = {"applied": False, "passed": False, "problems": problems}
    if problems:
        return result
    work = tempfile.mkdtemp(prefix="shoal-pr-")
    shutil.rmtree(work)
    try:
        code, text = _run(
            ["git", "worktree", "add", "--detach", work, "HEAD"], root
        )
        if code != 0:
            problems.append("worktree: " + text.strip()[-200:])
            return result
        apply = ["git", "apply", "--whitespace=nowarn", "-"]
        code, text = _run(apply, work, patch.encode("utf-8"))
        if code != 0:
            problems.append("patch does not apply: " + text.strip()[-200:])
            return result
        result["applied"] = True
        command = list(cfg["gate"])
        if command[0] == "node":
            command[0] = shutil.which("node") or "node"
        code, text = _run(command, work)
        result["gate"] = {"command": cfg["gate"], "exit_code": code}
        result["passed"] = code == 0
        result["output"] = text[-600:]
    except (OSError, subprocess.TimeoutExpired) as err:
        problems.append(f"gate did not run: {err}")
    finally:
        _run(["git", "worktree", "remove", "--force", work], root)
        shutil.rmtree(work, ignore_errors=True)
        _run(["git", "worktree", "prune"], root)
    return result


def make_bundle(root, state, cfg, issue_id: int, title: str, patch: str) -> dict:
    folder = Path(state) / "prs" / f"issue-{issue_id}"
    folder.mkdir(parents=True, exist_ok=True)
    branch = f"shoal-triage/issue-{issue_id}"
    checks = {"branch": branch, **run_gate(root, cfg, patch)}
    verdict = "passed" if checks["passed"] else "did not pass"
    body = (
        f"Draft fix for issue #{issue_id}, made by the triage service. A person "
        f"must review it before anything is merged.\n\nIssue title: {title!r}\n\n"
        f"Gate: the check {verdict} in a temporary worktree of HEAD "
        f"(see checks.json).\n"
    )
    files = {
        "branch.txt": branch + "\n",
        "patch.diff": patch,
        "body.md": body,
        "checks.json": json.dumps(checks, indent=2) + "\n",
    }
    for name, text in files.items():
        (folder / name).write_text(redact(text), encoding="utf-8", newline="\n")
    return checks
