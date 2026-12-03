"""Approval: the only place that writes. A person runs
`shoal-triage approve <id>`; the pending proposal is checked again (a file
can be edited by hand) and applied through the `shoal` command line, one
label at a time and then the comment. It is idempotent: once applied, a
second approval does nothing. Nothing is run through a shell."""

from __future__ import annotations

import subprocess
from pathlib import Path

from . import queue
from .config import TRIAGE_DIR, load_vocabulary
from .scrub import check_proposal, secret_values
from .shoalcli import shoal_command
from .validate import validate_proposal

AUTHOR = "shoal-triage"


def _subprocess_runner(argv, cwd):
    run = subprocess.run(
        argv, cwd=cwd, capture_output=True, text=True, timeout=60, shell=False
    )
    return run.returncode, run.stderr.strip()


def commands_for(root, proposal: dict, db=None) -> list:
    """The shoal commands that apply `proposal`, as argument lists."""
    issue = str(proposal["issue_id"])
    tail = ["--db", str(db)] if db else []
    base = shoal_command(root)
    commands = [
        base + ["label", "add", *tail, "--", issue, label]
        for label in proposal["labels"]
    ]
    if proposal["comment"] != "":
        commands.append(
            base
            + [
                "comment",
                "--author",
                AUTHOR,
                *tail,
                "--",
                issue,
                proposal["comment"],
            ]
        )
    return commands


def approve(root, issue_id, triage_dir=None, db=None, run=None, env=None) -> dict:
    """{status, commands, errors}; status is applied, already-applied,
    missing, refused or failed."""
    root = Path(root)
    folder = Path(triage_dir) if triage_dir else root / TRIAGE_DIR
    if queue.is_applied(folder, issue_id):
        return {"status": "already-applied", "commands": [], "errors": []}
    record = queue.load_pending(folder, issue_id)
    if record is None:
        return {"status": "missing", "commands": [], "errors": []}
    proposal = record["proposal"]
    checked = validate_proposal(
        proposal, issue_id, set(record.get("candidates", [])), load_vocabulary(root)
    )
    errors = list(checked["errors"])
    errors += [
        f"the proposal holds a {kind}"
        for kind in check_proposal(proposal, secret_values(env))
    ]
    if errors:
        return {"status": "refused", "commands": [], "errors": errors}
    commands = commands_for(root, proposal, db)
    runner = run or _subprocess_runner
    for argv in commands:
        code, why = runner(argv, str(root))
        if code != 0:
            return {
                "status": "failed",
                "commands": commands,
                "errors": [why or f"exit code {code}"],
            }
    queue.mark_applied(folder, issue_id, {"proposal": proposal})
    return {"status": "applied", "commands": commands, "errors": []}
