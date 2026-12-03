"""shoal-triage, the command line. Replay is the default; --live calls the
model and needs ANTHROPIC_API_KEY. See docs/specs/triage.md.

    run <issue-id> [--replay FILE | --script FILE | --live]
                   [--db FILE] [--triage-dir DIR] [--record FILE]
    pending [--triage-dir DIR]
    approve <issue-id> [--db FILE] [--triage-dir DIR]

Exit codes: run 0 queued, 1 rejected or no proposal; approve 0 applied or
already applied, 1 nothing to apply, refused or failed; 2 a mistake."""

from __future__ import annotations

import asyncio
import json
import os
import sys
from pathlib import Path

from ..config import repo_root, resolve_model
from . import queue
from .approve import approve
from .config import RECORDED, TRIAGE_DIR
from .fixtures import expand
from .pipeline import triage_live, triage_replay, triage_scripted

USAGE = (
    "usage: python -m shoal_agents.triage run <issue-id> [--live | --replay FILE\n"
    "                                       | --script FILE] [--db FILE]\n"
    "                                       [--triage-dir DIR] [--record FILE]\n"
    "       python -m shoal_agents.triage pending [--triage-dir DIR]\n"
    "       python -m shoal_agents.triage approve <issue-id> [--db FILE]\n"
    "                                       [--triage-dir DIR]\n"
)
_VALUE = ("--replay", "--script", "--db", "--triage-dir", "--record")


def _parse(argv):
    if not argv or argv[0] not in ("run", "pending", "approve"):
        return "give a command: run, pending or approve"
    args = {"command": argv[0], "live": False}
    words = []
    i = 1
    while i < len(argv):
        a = argv[i]
        if a == "--live":
            args["live"] = True
        elif a in _VALUE:
            i += 1
            if i >= len(argv):
                return f"{a} needs a value"
            args[a[2:].replace("-", "_")] = argv[i]
        elif a.startswith("-"):
            return f"unknown option {a}"
        else:
            words.append(a)
        i += 1
    if args["command"] == "pending":
        return args if not words else "pending takes no issue id"
    if len(words) != 1 or not words[0].isdigit() or int(words[0]) < 1:
        return "give one issue id"
    args["id"] = int(words[0])
    chosen = [k for k in ("live", "replay", "script") if args.get(k)]
    if len(chosen) > 1:
        return "choose one of --live, --replay, --script"
    return args


def _recording_for(root, issue_id):
    folder = Path(root) / RECORDED
    for meta in sorted(folder.glob("*.meta.json")):
        if json.loads(meta.read_text("utf-8")).get("issue_id") == issue_id:
            return folder / meta.name.replace(".meta.json", ".jsonl")
    return None


def _show(result) -> None:
    sys.stdout.write(json.dumps(result, indent=2) + "\n")


def _run(args, root) -> int:
    triage_dir = args.get("triage_dir")
    if args["live"]:
        if not os.environ.get("ANTHROPIC_API_KEY"):
            sys.stderr.write("--live needs ANTHROPIC_API_KEY in the environment\n")
            return 2
        result = asyncio.run(
            triage_live(
                root,
                args["id"],
                resolve_model(root, key="triage"),
                args.get("db"),
                triage_dir,
                record=args.get("record"),
            )
        )
    elif args.get("script"):
        data = json.loads(Path(args["script"]).read_text("utf-8"))
        moves = expand(data["moves"], args["id"], dict(os.environ))
        result = triage_scripted(
            root, args["id"], moves, args.get("db"), triage_dir
        )
    else:
        file = args.get("replay") or _recording_for(root, args["id"])
        if not file:
            sys.stderr.write(
                f"no recording answers issue {args['id']}; use --live or --script\n"
            )
            return 2
        result = triage_replay(root, args["id"], Path(file), triage_dir)
    result.pop("trace", None)
    _show(result)
    return 0 if result["status"] == "queued" else 1


def main(argv) -> int:
    args = _parse(argv)
    if isinstance(args, str):
        sys.stderr.write(f"{args}\n{USAGE}")
        return 2
    root = repo_root()
    triage_dir = (
        Path(args["triage_dir"]) if args.get("triage_dir") else root / TRIAGE_DIR
    )
    try:
        if args["command"] == "pending":
            for issue_id in queue.list_pending(triage_dir):
                sys.stdout.write(f"{issue_id}\n")
            return 0
        if args["command"] == "approve":
            result = approve(root, args["id"], triage_dir, args.get("db"))
            _show(result)
            return 0 if result["status"] in ("applied", "already-applied") else 1
        return _run(args, root)
    except Exception as err:  # noqa: BLE001 - one line, exit 2
        sys.stderr.write(f"shoal-triage: {err}\n")
        return 2
