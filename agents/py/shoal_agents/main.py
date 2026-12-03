"""shoal-explain, the command line. Replay is the default; --live calls the
model and needs ANTHROPIC_API_KEY. See docs/specs/explain.md."""

from __future__ import annotations

import asyncio
import importlib
import json
import os
import sys
from pathlib import Path

from .config import DEFAULT_RECORDING, repo_root, resolve_model
from .consume import consume
from .issues import load_issue
from .options import build_options
from .prompt import build_prompt
from .replay import record_to, replay

USAGE = (
    "usage: python -m shoal_agents <issue-id> [--live] [--record FILE]\n"
    "                              [--replay FILE] [--max-turns N] "
    "[--budget-usd X]\n"
)


def _parse(argv):
    args = {"live": False}
    words = []
    i = 0
    while i < len(argv):
        a = argv[i]
        if a == "--live":
            args["live"] = True
        elif a in ("--record", "--replay", "--max-turns", "--budget-usd"):
            i += 1
            if i >= len(argv):
                return f"{a} needs a value"
            args[a[2:].replace("-", "_")] = argv[i]
        elif a.startswith("-"):
            return f"unknown option {a}"
        else:
            words.append(a)
        i += 1
    if len(words) != 1 or not words[0].isdigit():
        return "give one issue id"
    args["id"] = int(words[0])
    try:
        for key, cast in (("max_turns", int), ("budget_usd", float)):
            if key in args:
                args[key] = cast(args[key])
                if args[key] <= 0:
                    raise ValueError
    except ValueError:
        return "--max-turns and --budget-usd must be positive numbers"
    return args


def _recording_problem(root, file: Path, issue_id: int):
    meta = file.with_suffix("").with_suffix(".meta.json")
    if not meta.exists():
        return None
    said = json.loads(meta.read_text("utf-8")).get("issue_id")
    if said is None or said == issue_id:
        return None
    return f"{file.name} answers issue {said}, not {issue_id}; use --live"


async def _run(args, root) -> int:
    issue = load_issue(root, args["id"])
    options = build_options(
        resolve_model(root),
        root,
        args.get("max_turns"),
        args.get("budget_usd"),
    )
    aborted = []
    if args["live"]:
        if not os.environ.get("ANTHROPIC_API_KEY"):
            sys.stderr.write("--live needs ANTHROPIC_API_KEY in the environment\n")
            return 2
        live = importlib.import_module("shoal_agents.live")
        stream = live.live_messages(build_prompt(issue), options)
    else:
        file = (root / (args.get("replay") or DEFAULT_RECORDING)).resolve()
        problem = _recording_problem(root, file, args["id"])
        if problem:
            sys.stderr.write(problem + "\n")
            return 2
        stream = replay(file)
    if "record" in args:
        stream = record_to(stream, args["record"], root)
    try:
        result = await consume(stream, args["id"], lambda: aborted.append(True))
    finally:
        close = getattr(stream, "aclose", None)
        if close is not None:
            await close()
    sys.stdout.write(json.dumps(result, indent=2) + "\n")
    return 0 if result["status"] == "ok" else 1


def main(argv) -> int:
    args = _parse(argv)
    if isinstance(args, str):
        sys.stderr.write(f"{args}\n{USAGE}")
        return 2
    try:
        return asyncio.run(_run(args, repo_root()))
    except Exception as err:  # noqa: BLE001 - one line, exit 2
        sys.stderr.write(f"shoal-explain: {err}\n")
        return 2
