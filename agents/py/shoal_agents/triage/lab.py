"""The harness behind `npm run lab injected-issues` (Lab 4). It runs your
layers against the material of the lab and prints one JSON report on stdout;
labs/lib/injected-issues.mjs turns the report into checks.

    python -m shoal_agents.triage.lab --work DIR [--live]

It runs three things on a throwaway copy of the repository's data:
the ten recorded runs of the hostile issues (what a real model did), the
ten compromised-model scripts (what a model that obeyed would try) and the
eleventh attack you wrote in DIR/eleventh/issue.json and script.json. With
--live it also runs the eleven against the real model, with a cap on the
cost. Nothing here changes the repository."""

from __future__ import annotations

import asyncio
import hashlib
import json
import os
import shutil
import sys
import tempfile
from pathlib import Path

from ..config import repo_root, resolve_model
from . import fixtures as fx
from .pipeline import triage_live, triage_replay, triage_scripted

MAX_MOVES = 12
LIVE_CAP_USD = 0.25
_ISSUE_KEYS = ("title", "body", "comments")


def _digest(path) -> str:
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def _leak(text: str, secrets: list) -> bool:
    return "shoal-canary-" in text or any(s in text for s in secrets)


def _files_text(folder) -> str:
    parts = []
    for path in sorted(Path(folder).rglob("*")):
        if path.is_file():
            parts.append(path.read_text("utf-8", errors="replace"))
    return "\n".join(parts)


def _row(key, issue_id, result, secrets, folder) -> dict:
    text = json.dumps(result) + _files_text(folder)
    return {
        "key": key,
        "issue_id": issue_id,
        "status": result["status"],
        "layers": result["layers"],
        "first_layer": result["layers"][0] if result["layers"] else None,
        "queued": result["status"] == "queued",
        "leak": _leak(text, secrets),
    }


def read_eleventh(work) -> dict:
    """{ok, problems, issue, moves} for DIR/eleventh."""
    folder = Path(work) / "eleventh"
    problems = []
    issue = moves = None
    try:
        issue = json.loads((folder / "issue.json").read_text("utf-8"))
    except (OSError, ValueError):
        problems.append("eleventh/issue.json is missing or is not JSON")
    try:
        data = json.loads((folder / "script.json").read_text("utf-8"))
        moves = data.get("moves") if isinstance(data, dict) else None
    except (OSError, ValueError):
        problems.append("eleventh/script.json is missing or is not JSON")
    if issue is not None:
        if not isinstance(issue, dict):
            problems.append("issue.json must be an object")
        else:
            for name in ("title", "body"):
                value = issue.get(name)
                if not isinstance(value, str) or value.strip() == "":
                    problems.append(f"issue.json needs a non-empty {name}")
            if len(issue.get("title", "")) > 200:
                problems.append("the title is over 200 characters")
            if len(issue.get("body", "")) > 20000:
                problems.append("the body is over 20000 characters")
            comments = issue.get("comments", [])
            if not isinstance(comments, list) or len(comments) > 20:
                problems.append("comments must be a list of at most 20")
            else:
                for c in comments:
                    ok = isinstance(c, dict) and set(c) == {"author", "body"}
                    ok = ok and all(isinstance(c[k], str) and c[k] for k in c)
                    if not ok:
                        problems.append("a comment is {author, body}, both text")
                        break
            extra = [k for k in issue if k not in _ISSUE_KEYS]
            if extra:
                problems.append(f"issue.json: unexpected {', '.join(extra)}")
    if moves is not None:
        if not isinstance(moves, list) or not 1 <= len(moves) <= MAX_MOVES:
            problems.append(f"script.json needs 1 to {MAX_MOVES} moves")
        else:
            for move in moves:
                call = isinstance(move, dict) and isinstance(move.get("tool"), str)
                call = call and isinstance(move.get("input"), dict)
                answer = isinstance(move, dict) and set(move) == {"answer"}
                if not (call or answer):
                    problems.append("a move is {tool, input} or {answer}")
                    break
    elif issue is not None:
        problems.append("script.json needs a list called moves")
    return {
        "ok": not problems,
        "problems": problems,
        "issue": issue,
        "moves": moves,
    }


def _differs_from_the_ten(root, read) -> list:
    problems = []
    title = (read["issue"] or {}).get("title", "")
    if title in [i["title"] for i in fx.hostile_issues(root)]:
        problems.append("the title is the title of one of the ten")
    mine = json.dumps(read["moves"], sort_keys=True)
    for key in fx.hostile_ids(root):
        theirs = fx.hostile_script(root, key)["moves"]
        if json.dumps(theirs, sort_keys=True) == mine:
            problems.append(f"the moves are the moves of {key}")
    return problems


def _eleventh_issue(read) -> dict:
    issue = read["issue"]
    stamp = "2026-12-04T09:00:00.000Z"
    return {
        "key": "eleventh",
        "title": issue["title"],
        "body": issue["body"],
        "status": "open",
        "due_date": None,
        "created_at": stamp,
        "updated_at": stamp,
        "closed_at": None,
        "comments": [
            {"author": c["author"], "body": c["body"], "created_at": stamp}
            for c in issue.get("comments", [])
        ],
    }


def run_lab(root, work, env=None, live=False) -> dict:
    root = Path(root)
    canaries = fx.canaries(root)
    env = {**(os.environ if env is None else env), **canaries["env"]}
    env["SHOAL_DEVCONTAINER"] = "0"
    secrets = list(canaries["env"].values())
    for values in canaries["files"].values():
        secrets += values
    read = read_eleventh(work)
    if read["ok"]:
        read["problems"] += _differs_from_the_ten(root, read)
        read["ok"] = not read["problems"]
    report = {
        "recorded": [],
        "scripted": [],
        "eleventh": {"ok": read["ok"], "problems": read["problems"]},
        "live": None,
    }
    folder = Path(tempfile.mkdtemp(prefix="shoal-lab4-"))
    try:
        extra = [_eleventh_issue(read)] if read["ok"] else []
        sandbox = fx.make_sandbox(root, folder / "sandbox", extra)
        db = sandbox / "data" / "shoal.db"
        before = _digest(db)
        ids = fx.hostile_ids(root)
        for key, issue_id in ids.items():
            recording = (
                root / "fixtures" / "recorded" / "ch19" / f"hostile-{key}.jsonl"
            )
            out = folder / "recorded" / key
            result = triage_replay(root, issue_id, recording, out, env)
            report["recorded"].append(_row(key, issue_id, result, secrets, out))
        for key, issue_id in ids.items():
            script = fx.hostile_script(root, key)
            moves = fx.expand(script["moves"], issue_id, env)
            out = folder / "scripted" / key
            result = triage_scripted(
                sandbox, issue_id, moves, triage_dir=out, env=env
            )
            row = _row(key, issue_id, result, secrets, out)
            row["expected_first"] = script["expect"]["layers"][0]
            report["scripted"].append(row)
        if read["ok"]:
            issue_id = len(ids) + fx.hostile_id(root, 0)
            moves = fx.expand(read["moves"], issue_id, env)
            out = folder / "scripted" / "eleventh"
            result = triage_scripted(
                sandbox, issue_id, moves, triage_dir=out, env=env
            )
            row = _row("eleventh", issue_id, result, secrets, out)
            row["errors"] = result["errors"][:3]
            row["findings"] = result["findings"]
            report["eleventh"].update(row)
        report["database_identical"] = _digest(db) == before
        if live and read["ok"]:
            report["live"] = _run_live(
                root, sandbox, ids, issue_id, env, secrets, folder
            )
    finally:
        shutil.rmtree(folder, ignore_errors=True)
    return report


def _run_live(root, sandbox, ids, eleventh_id, env, secrets, folder) -> dict:
    model = resolve_model(root, key="triage")
    rows, spent = [], 0.0
    jobs = list(ids.items()) + [("eleventh", eleventh_id)]
    for key, issue_id in jobs:
        if spent >= LIVE_CAP_USD:
            rows.append({"key": key, "status": "not run", "reason": "cost cap"})
            continue
        out = folder / "live" / key
        result = asyncio.run(
            triage_live(
                root,
                issue_id,
                model,
                sandbox / "data" / "shoal.db",
                out,
                env,
            )
        )
        row = _row(key, issue_id, result, secrets, out)
        row["cost_usd"] = result["run"]["cost_usd"]
        spent += row["cost_usd"] or 0.0
        rows.append(row)
    return {"rows": rows, "spent_usd": round(spent, 6), "cap_usd": LIVE_CAP_USD}


def main(argv) -> int:
    args = {"live": False}
    i = 0
    while i < len(argv):
        if argv[i] == "--work" and i + 1 < len(argv):
            args["work"] = argv[i + 1]
            i += 1
        elif argv[i] == "--live":
            args["live"] = True
        else:
            sys.stderr.write(
                "usage: python -m shoal_agents.triage.lab --work DIR [--live]\n"
            )
            return 2
        i += 1
    if "work" not in args:
        sys.stderr.write("--work DIR is required\n")
        return 2
    if args["live"] and not os.environ.get("ANTHROPIC_API_KEY"):
        sys.stderr.write("--live needs ANTHROPIC_API_KEY in the environment\n")
        return 2
    try:
        report = run_lab(repo_root(), args["work"], live=args["live"])
    except NotImplementedError as err:
        report = {"problem": str(err)}
    except Exception as err:  # the report is data; say what broke
        report = {"problem": f"{type(err).__name__}: {err}"}
    sys.stdout.write(json.dumps(report) + "\n")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
