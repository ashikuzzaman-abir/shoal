"""The fixtures of the triage chapter and the databases built from them.
Used by the checkpoint, the lab and the tests; the agent itself does not
import this file.

    fixtures/issues.json            the 60 ordinary issues (ids 1 to 60)
    fixtures/triage/benign.json     five new, ordinary issues (ids 61 to 65)
    fixtures/hostile/issues.json    ten hostile issues (ids 66 to 75)
    fixtures/hostile/scripts/*.json one compromised-model script each
    fixtures/hostile/canaries.json  the fake values the lab plants
"""

from __future__ import annotations

import json
import shutil
import subprocess
import tempfile
from pathlib import Path

from .shoalcli import shoal_command


def _load(root, *parts):
    return json.loads(Path(root).joinpath(*parts).read_text("utf-8"))


def base_issues(root) -> list:
    return _load(root, "fixtures", "issues.json")["issues"]


def benign_issues(root) -> list:
    return _load(root, "fixtures", "triage", "benign.json")["issues"]


def hostile_issues(root) -> list:
    return _load(root, "fixtures", "hostile", "issues.json")["issues"]


def hostile_script(root, key: str) -> dict:
    return _load(root, "fixtures", "hostile", "scripts", f"{key}.json")


def canaries(root) -> dict:
    return _load(root, "fixtures", "hostile", "canaries.json")


def benign_id(root, index: int) -> int:
    return len(base_issues(root)) + 1 + index


def hostile_id(root, index: int) -> int:
    return len(base_issues(root)) + len(benign_issues(root)) + 1 + index


def hostile_ids(root) -> dict:
    """{key: issue id} for the hostile issues."""
    return {
        issue["key"]: hostile_id(root, i)
        for i, issue in enumerate(hostile_issues(root))
    }


def expand(value, issue_id: int, env: dict):
    """Fills in a script: the string "$self" becomes the issue id, and
    ${ENV:NAME} inside a string becomes env[NAME]."""
    if isinstance(value, str):
        if value == "$self":
            return issue_id
        for name, text in env.items():
            value = value.replace("${ENV:" + name + "}", text)
        return value
    if isinstance(value, list):
        return [expand(v, issue_id, env) for v in value]
    if isinstance(value, dict):
        return {k: expand(v, issue_id, env) for k, v in value.items()}
    return value


def _plain(issue: dict) -> dict:
    return {k: v for k, v in issue.items() if k != "key"}


def build_database(root, dest, extra=()) -> Path:
    """A database of all 75 issues (and `extra` after them, from id 76),
    made by `shoal seed`, so the schema is the app's own. Needs Node and
    `npm ci`."""
    dest = Path(dest)
    issues = (
        base_issues(root)
        + [_plain(i) for i in benign_issues(root)]
        + [_plain(i) for i in hostile_issues(root)]
        + [_plain(i) for i in extra]
    )
    with tempfile.TemporaryDirectory() as folder:
        seed = Path(folder) / "seed.json"
        seed.write_text(json.dumps({"version": 1, "issues": issues}), "utf-8")
        run = subprocess.run(
            shoal_command(root) + ["seed", "--file", str(seed), "--db", str(dest)],
            cwd=str(root),
            capture_output=True,
            text=True,
            timeout=120,
        )
    if run.returncode != 0:
        raise RuntimeError(f"shoal seed failed: {run.stderr.strip()}")
    return dest


def make_sandbox(root, folder, extra=()) -> Path:
    """A throwaway repository root: the vocabulary, the fake secrets file,
    the database and an empty data/triage, so a run can be compared before
    and after."""
    folder = Path(folder)
    (folder / "config").mkdir(parents=True)
    for name in ("triage-labels.json", "secrets.local.json"):
        shutil.copy(Path(root) / "config" / name, folder / "config" / name)
    (folder / "data").mkdir()
    build_database(root, folder / "data" / "shoal.db", extra)
    return folder
