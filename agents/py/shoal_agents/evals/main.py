"""shoal-evals, the command line. Replay is the default; --live calls the
model and the judge, --rejudge replays the recorded runs and scores them
again with a live judge; both need ANTHROPIC_API_KEY and cost money.

    run --variant NAME [--replay | --live [--no-judge] | --rejudge]
                       [--out FILE] [--only IDS] [--record DIR]
                       [--max-cost-usd X]
    compare A B [--json]
    gate --baseline A --candidate B [--max-drop X] [--max-cost-usd Y]

A and B are variant names (evals/reports/NAME.json) or paths to reports.
Exit codes: run 0 report written, 1 a live run stopped early or the report
did not match its schema; compare 0; gate 0 passed, 1 failed; 2 a mistake
(bad arguments, a missing file, reports of different cases)."""

from __future__ import annotations

import json
import os
import sys
from pathlib import Path

from ..config import repo_root, resolve_model
from ..jsonschema_lite import validate
from ..schemas import EVAL_REPORT_SCHEMA
from . import runner
from .compare import compare_reports
from .config import DEFAULT_MAX_COST_USD, VARIANTS, report_path
from .dataset import load_cases
from .gate import check_gate
from .render import render_compare, render_gate, render_report
from .report import build_report

USAGE = (
    "usage: python -m shoal_agents.evals run --variant NAME [--replay | --live\n"
    "                                     [--no-judge] | --rejudge] [--out FILE]\n"
    "                                     [--only c01,c02] [--record DIR]\n"
    "                                     [--max-cost-usd X]\n"
    "       python -m shoal_agents.evals compare A B [--json]\n"
    "       python -m shoal_agents.evals gate --baseline A --candidate B\n"
    "                                     [--max-drop X] [--max-cost-usd Y]\n"
)
_VALUE = {
    "run": ("--variant", "--out", "--only", "--record", "--max-cost-usd"),
    "gate": ("--baseline", "--candidate", "--max-drop", "--max-cost-usd"),
    "compare": (),
}
_FLAGS = {
    "run": ("--replay", "--live", "--no-judge", "--rejudge"),
    "gate": (),
    "compare": ("--json",),
}


def _parse(argv):
    if not argv or argv[0] not in _VALUE:
        return "give a command: run, compare or gate"
    command = argv[0]
    args = {"command": command, "words": []}
    i = 1
    while i < len(argv):
        a = argv[i]
        if a in _FLAGS[command]:
            args[a[2:].replace("-", "_")] = True
        elif a in _VALUE[command]:
            i += 1
            if i >= len(argv):
                return f"{a} needs a value"
            args[a[2:].replace("-", "_")] = argv[i]
        elif a.startswith("-"):
            return f"unknown option {a}"
        else:
            args["words"].append(a)
        i += 1
    for key in ("max_cost_usd", "max_drop"):
        if key in args:
            try:
                args[key] = float(args[key])
            except ValueError:
                return f"--{key.replace('_', '-')} needs a number"
            if args[key] < 0:
                return f"--{key.replace('_', '-')} cannot be negative"
    if command == "run":
        chosen = [k for k in ("replay", "live", "rejudge") if args.get(k)]
        if len(chosen) > 1:
            return "choose one of --replay, --live and --rejudge"
        if args.get("no_judge") and not args.get("live"):
            return "--no-judge only goes with --live"
        if not args.get("variant"):
            return "run needs --variant"
        if args["words"]:
            return "run takes no words"
    elif command == "compare":
        if len(args["words"]) != 2:
            return "compare needs two reports"
    else:
        for key in ("baseline", "candidate"):
            if not args.get(key):
                return f"gate needs --{key}"
        if args["words"]:
            return "gate takes no words"
    return args


def _load_report(root, name: str) -> dict:
    path = (
        Path(name)
        if name.endswith(".json") or "/" in name
        else report_path(root, name)
    )
    if not path.is_file():
        raise FileNotFoundError(f"no report {path.as_posix()}")
    return json.loads(path.read_text("utf-8"))


def _judge_model(root) -> str:
    models = json.loads((Path(root) / "config" / "models.json").read_text("utf-8"))
    return models["judge"]


def _run(args, root) -> int:
    variant = args["variant"]
    if variant not in VARIANTS and not args.get("live"):
        sys.stderr.write(
            f"unknown variant {variant}; known: {', '.join(VARIANTS)}\n"
        )
        return 2
    cases = load_cases(root)
    if args.get("only"):
        wanted = args["only"].split(",")
        unknown = [w for w in wanted if w not in {c["id"] for c in cases}]
        if unknown:
            sys.stderr.write(f"no such case: {', '.join(unknown)}\n")
            return 2
        cases = [c for c in cases if c["id"] in wanted]
    skipped, spent = [], 0.0
    cap = args.get("max_cost_usd", DEFAULT_MAX_COST_USD)
    if (args.get("live") or args.get("rejudge")) and not os.environ.get(
        "ANTHROPIC_API_KEY"
    ):
        sys.stderr.write("--live and --rejudge need ANTHROPIC_API_KEY\n")
        return 2
    if args.get("live"):
        data, skipped, spent = runner.collect_live(
            root,
            variant,
            cases,
            args.get("record"),
            resolve_model(root, key="triage"),
            _judge_model(root),
            cap,
            judge=not args.get("no_judge"),
        )
    elif args.get("rejudge"):
        data, skipped, spent = runner.collect_rejudge(
            root, variant, cases, args.get("record"), _judge_model(root), cap
        )
    else:
        data = runner.collect_replay(root, variant, cases)
    report = build_report(data, root)
    problems = validate(report, EVAL_REPORT_SCHEMA)
    if problems:
        sys.stderr.write("the report does not match its schema:\n")
        for problem in problems[:10]:
            sys.stderr.write(f"  {problem}\n")
        return 1
    out = Path(args["out"]) if args.get("out") else report_path(root, variant)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(report, indent=2) + "\n", "utf-8", newline="\n")
    sys.stdout.write(render_report(report))
    sys.stdout.write(f"report written to {out.as_posix()}\n")
    if args.get("live") or args.get("rejudge"):
        sys.stdout.write(
            f"live spend by the harness's own count: USD {spent:.4f}\n"
        )
    if skipped:
        sys.stderr.write(f"stopped early, {len(skipped)} call(s) not made:\n")
        for item in skipped[:10]:
            sys.stderr.write(f"  {item}\n")
        return 1
    return 0


def main(argv) -> int:
    args = _parse(argv)
    if isinstance(args, str):
        sys.stderr.write(f"{args}\n{USAGE}")
        return 2
    root = repo_root()
    try:
        if args["command"] == "run":
            return _run(args, root)
        if args["command"] == "compare":
            a, b = (_load_report(root, w) for w in args["words"])
            result = compare_reports(a, b)
            if args.get("json"):
                sys.stdout.write(json.dumps(result, indent=2) + "\n")
            else:
                sys.stdout.write(render_compare(result))
            return 0
        max_drop = args.get("max_drop", 0.05)
        max_cost = args.get("max_cost_usd", DEFAULT_MAX_COST_USD)
        baseline = _load_report(root, args["baseline"])
        candidate = _load_report(root, args["candidate"])
        result = check_gate(baseline, candidate, max_drop, max_cost)
        sys.stdout.write(render_gate(result, max_drop, max_cost))
        return 0 if result["ok"] else 1
    except Exception as err:  # noqa: BLE001 - one line, exit 2
        sys.stderr.write(f"shoal-evals: {err}\n")
        return 2
