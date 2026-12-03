"""Command line for the Leverage Log."""
from __future__ import annotations

import argparse
import codecs
import json
import os
import sys
from pathlib import Path
from typing import Any, Callable, List, Optional

from . import __version__, buildreport, cost as cost_tools, prompts
from . import repo as repo_tools
from . import report, store, timeutil
from .errors import LeverageError, UsageError
from .prompts import ACTIVITIES, MODES, OUTCOMES, SEVERITIES, TIERS

BOM = "\ufeff"

DESCRIPTION = """\
Time your own work, with and without an AI agent, and compare it later.

Typical use:
  leverage start "Fix date parsing" --tier low --mode hand --estimate 20
  leverage stop
  leverage cost import result.json
  leverage annotate a3f9c2 --activity bugfix --outcome merged
  leverage report
  leverage build-report --out docs/build-report.md
"""


def _arg(parse: Callable[[str], Any], label: str) -> Callable[[str], Any]:
    """Wrap a prompts parser so argparse shows its message."""

    def convert(text: str) -> Any:
        try:
            return parse(text)
        except ValueError as err:
            raise argparse.ArgumentTypeError(str(err))

    convert.__name__ = label
    return convert


def _num(value: float) -> str:
    return ("%.2f" % value).rstrip("0").rstrip(".")


def _clean(text: Any) -> str:
    """One printable line: control characters become spaces."""
    return "".join(c if c.isprintable() else " " for c in str(text))


def _shorten(text: str, width: int) -> str:
    text = _clean(text)
    return text if len(text) <= width else text[: width - 3] + "..."


def _resolve_repo(name: Optional[str]) -> str:
    if name and name != ".":
        return name
    found = repo_tools.detect_repo()
    if found is None:
        raise UsageError("not inside a git repository; pass --repo NAME")
    return found


def _running(lines: List[store.Line], repo: Optional[str] = None
             ) -> List[store.Line]:
    return [
        line for line in lines
        if line.record is not None
        and store.is_running(line.record)
        and (repo is None or line.record.get("repo") == repo)
    ]


def _newest(lines: List[store.Line]) -> store.Line:
    return max(
        lines, key=lambda l: (str(l.record.get("started_at")), l.number)
    )


# start ---------------------------------------------------------------------


def cmd_start(args: argparse.Namespace) -> int:
    task = args.task.strip()
    if not task:
        raise UsageError("the task description cannot be empty")
    interactive = prompts.is_interactive()
    missing = [
        flag for flag, value in (
            ("--tier", args.tier),
            ("--mode", args.mode),
            ("--estimate", args.estimate),
        ) if value is None
    ]
    if missing and not interactive:
        raise UsageError(
            "missing required option(s): %s (they are only asked for in "
            "a terminal)" % ", ".join(missing)
        )
    repo = _resolve_repo(args.repo)
    db = store.Store()
    lines = db.load()
    clash = _running(lines, repo)
    if clash and not args.concurrent:
        first = clash[0].record
        raise LeverageError(
            "%s is already running in %s: %s. Stop it first, or pass "
            "--concurrent." % (first["id"], repo, _shorten(first["task"], 50))
        )
    tier = args.tier or prompts.ask(
        "Risk tier (%s):" % ", ".join(TIERS),
        prompts.parse_choice(TIERS, "tier"),
    )
    mode = args.mode or prompts.ask(
        "Mode (%s):" % ", ".join(MODES), prompts.parse_choice(MODES, "mode")
    )
    estimate = args.estimate
    if estimate is None:
        estimate = prompts.ask(
            "Estimate in minutes:", prompts.parse_estimate
        )
    started = args.at or timeutil.utcnow()
    record = store.new_record(
        store.new_id(lines), task, repo, tier, mode, estimate,
        timeutil.to_iso(started), __version__,
    )
    db.append(record)
    print(
        "Started %s: %s [%s, %s, %s, estimate %s min]"
        % (record["id"], _clean(task), repo, tier, mode, _num(estimate))
    )
    return 0


# stop ----------------------------------------------------------------------


def _pick_running(lines: List[store.Line], id_arg: Optional[str]
                  ) -> store.Line:
    if id_arg:
        line = store.resolve(lines, id_arg)
        if not store.is_running(line.record):
            raise LeverageError("%s is already stopped" % line.record["id"])
        return line
    running = _running(lines)
    if not running:
        raise LeverageError("nothing to stop: no entry is running")
    here = repo_tools.detect_repo()
    if here is not None:
        mine = _running(lines, here)
        if mine:
            return _newest(mine)
    if len(running) == 1:
        return running[0]
    listing = "\n".join(
        "  %s  %s  %s" % (l.record["id"], l.record.get("repo"),
                          _shorten(l.record.get("task", ""), 40))
        for l in running
    )
    raise LeverageError(
        "several entries are running; pass an id:\n%s" % listing
    )


def cmd_stop(args: argparse.Namespace) -> int:
    interactive = prompts.is_interactive()
    answers = (
        ("--perceived", args.perceived),
        ("--interventions", args.interventions),
        ("--review-min", args.review_min),
        ("--verification", args.verification),
        ("--explain", args.explain),
    )
    missing = [flag for flag, value in answers if value is None]
    if args.cost_usd is None and (
        args.tokens_in is not None or args.tokens_out is not None
    ):
        raise UsageError(
            "--tokens-in and --tokens-out go with --cost-usd. Nothing was "
            "written."
        )
    if missing and not interactive:
        raise UsageError(
            "missing answer(s): %s. Pass them as flags when input is not "
            "a terminal. Nothing was written." % ", ".join(missing)
        )
    db = store.Store()
    lines = db.load()
    line = _pick_running(lines, args.id)
    record = dict(line.record)
    estimate = record.get("estimate_min")
    started = timeutil.parse_iso(record["started_at"])
    stopped = args.at or timeutil.utcnow()
    if stopped < started:
        raise UsageError("--at is earlier than the start (%s)"
                         % record["started_at"])
    est_text = _num(estimate) if isinstance(estimate, (int, float)) else "?"

    # The felt speedup is recorded before the measured one is shown, so
    # the real number cannot colour the answer.
    perceived = args.perceived
    if perceived is None:
        perceived = prompts.ask(
            "Compared with your estimate of %s min, how fast did this "
            "feel? (2 = twice as fast, 1 = as expected, 0.5 = twice as "
            "slow):" % est_text,
            prompts.parse_speedup,
        )
    minutes = timeutil.minutes_between(started, stopped)
    elapsed = round(minutes, 1)
    measured = None
    if isinstance(estimate, (int, float)) and elapsed > 0:
        measured = round(estimate / elapsed, 2)
    print(
        "Elapsed: %.1f min (estimate %s min, measured speedup %s)"
        % (elapsed, est_text,
           "n/a" if measured is None else "%.2fx" % measured)
    )
    interventions = args.interventions
    if interventions is None:
        interventions = prompts.ask(
            "How many times did you step in to correct or redirect the "
            "work?", prompts.parse_count,
        )
    review_min = args.review_min
    if review_min is None:
        review_min = prompts.ask(
            "Minutes spent reviewing the result:", prompts.parse_minutes
        )
    verification = args.verification
    if verification is None:
        verification = prompts.ask(
            "How did you verify it? Choose from %s (comma separated), or "
            "none:" % ", ".join(prompts.VERIFICATION),
            prompts.parse_verification,
        )
    explain = args.explain
    if explain is None:
        explain = prompts.ask(
            "Could you explain the change without looking at it? (yes/no):",
            prompts.parse_yes_no,
        )
    record.update({
        "stopped_at": timeutil.to_iso(stopped),
        "elapsed_min": elapsed,
        "perceived_speedup": perceived,
        "measured_speedup": measured,
        "interventions": interventions,
        "review_min": review_min,
        "verification": verification,
        "explain_without_looking": explain,
    })
    if args.cost_usd is not None:
        record["cost"] = cost_tools.make_cost(
            args.tokens_in, args.tokens_out, args.cost_usd,
            cost_tools.SOURCE_MANUAL, timeutil.to_iso(stopped),
        )
    line.set_record(record)
    db.save(lines)
    print("Stopped %s." % record["id"])
    if record.get("cost"):
        print("Cost: %s (%s)." % (
            cost_tools.describe(record["cost"]),
            cost_tools.SOURCE_LABELS.get(record["cost"].get("source"), "?"),
        ))
    return 0


# defect --------------------------------------------------------------------


def cmd_defect(args: argparse.Namespace) -> int:
    note = args.note
    if note is None and not prompts.is_interactive():
        raise UsageError("missing option: --note")
    db = store.Store()
    lines = db.load()
    line = store.resolve(lines, args.id)
    if note is None:
        note = prompts.ask("What was the defect?", prompts.parse_text)
    record = dict(line.record)
    defects = list(record.get("defects") or [])
    defects.append({
        "found_at": timeutil.to_iso(args.at or timeutil.utcnow()),
        "note": note.strip(),
        "severity": args.severity,
    })
    record["defects"] = defects
    line.set_record(record)
    db.save(lines)
    print("Recorded a %s defect on %s (%d in total)."
          % (args.severity, record["id"], len(defects)))
    return 0


# annotate ------------------------------------------------------------------


def cmd_annotate(args: argparse.Namespace) -> int:
    if args.activity is None and args.outcome is None:
        raise UsageError(
            "nothing to annotate: pass --activity (%s) and/or --outcome (%s)"
            % (", ".join(ACTIVITIES), ", ".join(OUTCOMES))
        )
    db = store.Store()
    lines = db.load()
    line = store.resolve(lines, args.id)
    record = dict(line.record)
    said = []
    if args.activity is not None:
        record["activity"] = args.activity
        said.append("activity %s" % args.activity)
    if args.outcome is not None:
        record["outcome"] = args.outcome
        said.append("outcome %s" % args.outcome)
    line.set_record(record)
    db.save(lines)
    print("Annotated %s: %s." % (record["id"], ", ".join(said)))
    return 0


# list ----------------------------------------------------------------------


def cmd_list(args: argparse.Namespace) -> int:
    lines = store.Store().load()
    repo = _resolve_repo(args.repo) if args.repo else None
    chosen = [
        l for l in lines
        if l.record is not None
        and (repo is None or l.record.get("repo") == repo)
        and (not args.running or store.is_running(l.record))
        and (not args.unannotated or l.record.get("activity") is None)
    ]
    chosen.sort(
        key=lambda l: (str(l.record.get("started_at")), l.number),
        reverse=True,
    )
    if not chosen:
        print("No entries.")
        return 0
    for line in chosen[: args.limit]:
        r = line.record
        state = "running" if store.is_running(r) else "stopped"
        estimate = r.get("estimate_min")
        elapsed = r.get("elapsed_min")
        print(
            "%-6s  %-7s  %-12s  %-6s  %-9s  %6s  %7s  %s" % (
                _shorten(r.get("id", "?"), 6),
                state,
                _shorten(r.get("repo", "?"), 12),
                r.get("tier", "?"),
                r.get("mode", "?"),
                "%sm" % _num(estimate) if isinstance(estimate, (int, float))
                else "-",
                "%.1fm" % elapsed if isinstance(elapsed, (int, float))
                else "-",
                _shorten(r.get("task", ""), 40),
            )
        )
    return 0


# cost import ---------------------------------------------------------------


def _decode(data: bytes, where: str) -> str:
    # Windows PowerShell 5.1 saves > redirects as UTF-16 with a byte order
    # mark, and may put a UTF-8 mark in front of piped text; both are read.
    if data.startswith((codecs.BOM_UTF16_LE, codecs.BOM_UTF16_BE)):
        return data.decode("utf-16")
    try:
        return data.decode("utf-8-sig")
    except UnicodeDecodeError:
        raise LeverageError(
            "%s is not UTF-8 or UTF-16 text. Save the output of claude -p "
            "to a file as it is, without converting it." % where
        )


def _read_input(name: str) -> str:
    if name == "-":
        raw = getattr(sys.stdin, "buffer", None)
        if raw is not None:
            return _decode(raw.read(), "standard input")
        return sys.stdin.read().lstrip(BOM)
    try:
        with open(name, "rb") as handle:
            data = handle.read()
    except FileNotFoundError:
        raise LeverageError("no such file: %s" % name)
    return _decode(data, name)


def _pick_for_cost(lines: List[store.Line], args: argparse.Namespace
                   ) -> store.Line:
    if args.id:
        return store.resolve(lines, args.id)
    repo = _resolve_repo(args.repo)
    stopped = [
        l for l in lines
        if l.record is not None
        and not store.is_running(l.record)
        and l.record.get("repo") == repo
    ]
    if not stopped:
        raise LeverageError(
            "no stopped entry for %s yet. Stop the entry first, or pass "
            "--id." % repo
        )
    return max(
        stopped, key=lambda l: (str(l.record.get("stopped_at")), l.number)
    )


def cmd_cost_import(args: argparse.Namespace) -> int:
    text = _read_input(args.file)
    try:
        found = cost_tools.read_result(text)
    except cost_tools.CostFormatError as err:
        where = "standard input" if args.file == "-" else args.file
        raise LeverageError(
            "cannot read a cost from %s: %s. Save the output of claude -p "
            "run with --output-format json or stream-json." % (where, err)
        )
    db = store.Store()
    lines = db.load()
    line = _pick_for_cost(lines, args)
    record = dict(line.record)
    if record.get("cost") and not args.replace:
        raise LeverageError(
            "%s already has a cost (%s). Pass --replace to overwrite it."
            % (record["id"], cost_tools.describe(record["cost"]))
        )
    record["cost"] = cost_tools.make_cost(
        found["tokens_in"], found["tokens_out"], found["usd"],
        found["source"], timeutil.to_iso(timeutil.utcnow()),
    )
    line.set_record(record)
    db.save(lines)
    session = found.get("session_id")
    print("Imported cost for %s: %s (%s%s)." % (
        record["id"],
        cost_tools.describe(record["cost"]),
        cost_tools.SOURCE_LABELS[found["source"]],
        ", session %s" % _clean(session)
        if isinstance(session, str) and session else "",
    ))
    if found.get("subtype") not in (None, "success"):
        print("Note: the run ended with %s; the figures cover what it did "
              "before it stopped." % _clean(found["subtype"]))
    return 0


def cmd_cost_set(args: argparse.Namespace) -> int:
    db = store.Store()
    lines = db.load()
    line = _pick_for_cost(lines, args)
    record = dict(line.record)
    if record.get("cost") and not args.replace:
        raise LeverageError(
            "%s already has a cost (%s). Pass --replace to overwrite it."
            % (record["id"], cost_tools.describe(record["cost"]))
        )
    record["cost"] = cost_tools.make_cost(
        args.tokens_in, args.tokens_out, args.usd, cost_tools.SOURCE_MANUAL,
        timeutil.to_iso(timeutil.utcnow()),
    )
    line.set_record(record)
    db.save(lines)
    print("Set cost for %s: %s (typed in)."
          % (record["id"], cost_tools.describe(record["cost"])))
    return 0


# report --------------------------------------------------------------------


def cmd_report(args: argparse.Namespace) -> int:
    lines = store.Store().load()
    repo = _resolve_repo(args.repo) if args.repo else None
    result = report.build_report(
        store.records(lines), repo=repo, tier=args.tier, mode=args.mode,
        since=args.since,
    )
    if args.json:
        print(json.dumps(result, indent=2))
    else:
        sys.stdout.write(report.render_text(result))
    return 0


def cmd_build_report(args: argparse.Namespace) -> int:
    if args.json and args.out:
        raise UsageError("--json prints the figures; it cannot be combined "
                         "with --out")
    lines = store.Store().load()
    repo = _resolve_repo(args.repo)
    figures = buildreport.aggregate(store.records(lines), repo)
    if args.json:
        print(json.dumps(figures, indent=2))
        return 0
    block = buildreport.render(figures)
    if not args.out:
        sys.stdout.write(block)
        return 0
    path = Path(args.out).expanduser()
    existing = None
    if path.exists():
        existing = _decode(path.read_bytes(), str(path))
    merged = buildreport.merge_block(existing, block)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_bytes(merged.encode("utf-8"))
    os.replace(str(tmp), str(path))
    print("Wrote the build report for %s to %s (%d stopped entries)."
          % (repo, path, figures["entries"]["stopped"]))
    return 0


def cmd_path(args: argparse.Namespace) -> int:
    print(store.log_path())
    return 0


# parser --------------------------------------------------------------------


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="leverage",
        description=DESCRIPTION,
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog="Run 'leverage COMMAND --help' for the options of a command.",
    )
    parser.add_argument(
        "--version", action="version", version="leverage %s" % __version__
    )
    sub = parser.add_subparsers(dest="command", metavar="COMMAND")
    at_type = _arg(timeutil.parse_iso, "time")
    speedup = _arg(prompts.parse_speedup, "speedup")

    p = sub.add_parser(
        "start", help="begin timing a task",
        description="Begin timing a task. Missing options are asked for "
        "when you run this in a terminal.",
    )
    p.add_argument("task", help="what you are about to do")
    p.add_argument("--tier", type=_arg(prompts.parse_choice(TIERS, "tier"),
                                       "tier"),
                   help="risk tier: low, medium or high")
    p.add_argument("--mode", type=_arg(prompts.parse_choice(MODES, "mode"),
                                       "mode"),
                   help="hand, assisted or delegated")
    p.add_argument("--estimate", type=_arg(prompts.parse_estimate, "minutes"),
                   metavar="MIN", help="your estimate, in minutes")
    p.add_argument("--repo", help="repository name (default: the git top "
                   "level folder)")
    p.add_argument("--at", type=at_type, metavar="ISO",
                   help="backdate the start, for example 2026-11-29T09:00:00Z")
    p.add_argument("--concurrent", action="store_true",
                   help="allow a second running entry in the same repo")
    p.set_defaults(func=cmd_start)

    p = sub.add_parser(
        "stop", help="stop timing and record how it went",
        description="Stop an entry. Your perceived speedup is asked first, "
        "before the elapsed time is shown. Every question has a flag for "
        "scripts; without a terminal, all flags are required.",
        epilog="ID may be any unambiguous prefix. Without an ID, the most "
        "recent running entry of the current repo is used.",
    )
    p.add_argument("id", nargs="?", help="entry id (optional)")
    p.add_argument("--at", type=at_type, metavar="ISO",
                   help="stop time (default: now)")
    p.add_argument("--perceived", type=speedup, metavar="X",
                   help="how fast it felt against your estimate: 2, 2x, 0.5")
    p.add_argument("--interventions", type=_arg(prompts.parse_count, "count"),
                   metavar="N", help="times you stepped in to redirect")
    p.add_argument("--review-min", type=_arg(prompts.parse_minutes, "minutes"),
                   metavar="N", help="minutes spent reviewing the result")
    p.add_argument("--verification",
                   type=_arg(prompts.parse_verification, "verification"),
                   metavar="LIST",
                   help="comma list of types, tests, ran, line-review; "
                   "or none")
    p.add_argument("--explain", type=_arg(prompts.parse_yes_no, "answer"),
                   metavar="yes|no",
                   help="could you explain the change without looking?")
    p.add_argument("--cost-usd", type=_arg(cost_tools.parse_usd, "dollars"),
                   metavar="X",
                   help="the session's estimated cost from /usage, such as "
                   "0.55 (optional)")
    p.add_argument("--tokens-in",
                   type=_arg(cost_tools.parse_tokens, "tokens"), metavar="N",
                   help="input tokens, cache reads and writes included: "
                   "12345, 1.2k or 1.5m (optional, with --cost-usd)")
    p.add_argument("--tokens-out",
                   type=_arg(cost_tools.parse_tokens, "tokens"), metavar="N",
                   help="output tokens (optional, with --cost-usd)")
    p.set_defaults(func=cmd_stop)

    p = sub.add_parser("defect", help="record a defect found later",
                       description="Attach a defect to an entry.")
    p.add_argument("id", help="entry id or unambiguous prefix")
    p.add_argument("--note", help="what was wrong")
    p.add_argument("--severity", choices=SEVERITIES, default="medium",
                   help="low, medium or high (default: medium)")
    p.add_argument("--at", type=at_type, metavar="ISO",
                   help="when it was found (default: now)")
    p.set_defaults(func=cmd_defect)

    p = sub.add_parser(
        "annotate", help="say what kind of work an entry was, and how it ended",
        description="Add an activity and/or an outcome to an entry, now or "
        "long after it was stopped. Both are optional keys; older entries "
        "without them stay valid.",
        epilog="activities: %s. outcomes: %s. ID may be any unambiguous "
        "prefix." % (", ".join(ACTIVITIES), ", ".join(OUTCOMES)),
    )
    p.add_argument("id", help="entry id or unambiguous prefix")
    p.add_argument("--activity",
                   type=_arg(prompts.parse_choice(ACTIVITIES, "activity"),
                             "activity"),
                   metavar="NAME", help="one of: %s" % ", ".join(ACTIVITIES))
    p.add_argument("--outcome",
                   type=_arg(prompts.parse_choice(OUTCOMES, "outcome"),
                             "outcome"),
                   metavar="NAME", help="merged or abandoned")
    p.set_defaults(func=cmd_annotate)

    p = sub.add_parser("list", help="show entries, newest first",
                       description="Show entries, newest first.")
    p.add_argument("--repo", help="only this repo ('.' for the current one)")
    p.add_argument("--running", action="store_true",
                   help="only entries that are still running")
    p.add_argument("--limit", type=_arg(_positive, "count"), default=20,
                   metavar="N", help="how many to show (default: 20)")
    p.add_argument("--unannotated", action="store_true",
                   help="only entries with no activity (see annotate)")
    p.set_defaults(func=cmd_list)

    p = sub.add_parser(
        "report", help="medians and ranges per tier and mode",
        description="Summarise stopped entries per risk tier and mode. "
        "Groups are never combined, and groups with fewer than 10 entries "
        "are flagged.",
    )
    p.add_argument("--repo", help="only this repo ('.' for the current one)")
    p.add_argument("--tier", choices=TIERS, help="only this risk tier")
    p.add_argument("--mode", choices=MODES, help="only this mode")
    p.add_argument("--since", type=_arg(timeutil.parse_date, "date"),
                   metavar="YYYY-MM-DD", help="entries started on or after")
    p.add_argument("--json", action="store_true",
                   help="print the groups as JSON")
    p.set_defaults(func=cmd_report)

    p = sub.add_parser(
        "build-report", help="write the one-page build report",
        description="Summarise one repository's stopped entries as a page "
        "of aggregates between <!-- leverage:begin --> and <!-- "
        "leverage:end --> markers: entries by tier and mode, review and "
        "quality, cost by activity and cost per merged change. It holds no "
        "task text and no single multiplier. Without --out the block is "
        "printed; with --out it replaces the marked block in FILE (or is "
        "added to the end of it, or creates it).",
    )
    p.add_argument("--repo", help="repository name (default: the git top "
                   "level folder)")
    p.add_argument("--out", metavar="FILE",
                   help="write the block into this file")
    p.add_argument("--json", action="store_true",
                   help="print the figures as JSON instead")
    p.set_defaults(func=cmd_build_report)

    p = sub.add_parser(
        "cost", help="attach token and cost figures to an entry",
        description="Attach token and cost figures to an entry: import "
        "them from the output of claude -p, or set them by hand from what "
        "/usage showed in an interactive session.",
    )
    cost_sub = p.add_subparsers(dest="cost_command", metavar="ACTION")
    ci = cost_sub.add_parser(
        "import", help="read the cost of a claude -p run from its output",
        description="Read total_cost_usd and the token counts from the "
        "output of claude -p --output-format json (one result object) or "
        "--output-format stream-json (the last result line), and store "
        "them on an entry. The figures are Claude Code's estimates.",
        epilog="Without --id, the most recently stopped entry of the "
        "current repo is used. FILE may be - for standard input.",
    )
    ci.add_argument("file", metavar="FILE",
                    help="the saved output of claude -p, or - for stdin")
    ci.add_argument("--id", help="entry id or unambiguous prefix")
    ci.add_argument("--repo", help="repository name, when not inside one")
    ci.add_argument("--replace", action="store_true",
                    help="overwrite a cost the entry already has")
    ci.set_defaults(func=cmd_cost_import)
    cs = cost_sub.add_parser(
        "set", help="type in the cost of a session, as /usage showed it",
        description="Store a cost read off Claude Code's /usage screen on an "
        "entry that is already stopped. (leverage stop --cost-usd does the "
        "same while stopping.)",
        epilog="Without --id, the most recently stopped entry of the "
        "current repo is used.",
    )
    cs.add_argument("--usd", required=True,
                    type=_arg(cost_tools.parse_usd, "dollars"), metavar="X",
                    help="the estimated cost, such as 0.55")
    cs.add_argument("--tokens-in",
                    type=_arg(cost_tools.parse_tokens, "tokens"), metavar="N",
                    help="input tokens, cache reads and writes included")
    cs.add_argument("--tokens-out",
                    type=_arg(cost_tools.parse_tokens, "tokens"), metavar="N",
                    help="output tokens")
    cs.add_argument("--id", help="entry id or unambiguous prefix")
    cs.add_argument("--repo", help="repository name, when not inside one")
    cs.add_argument("--replace", action="store_true",
                    help="overwrite a cost the entry already has")
    cs.set_defaults(func=cmd_cost_set)
    p.set_defaults(func=lambda a: _need_action(p))

    p = sub.add_parser("path", help="print where log.jsonl lives",
                       description="Print the full path of log.jsonl.")
    p.set_defaults(func=cmd_path)
    return parser


def _positive(text: str) -> int:
    value = prompts.parse_count(text)
    if value < 1:
        raise ValueError("expected a whole number of 1 or more")
    return value


def _need_action(parser: argparse.ArgumentParser) -> int:
    parser.print_usage(sys.stderr)
    print("leverage: cost needs an action, for example: import", file=sys.stderr)
    return 2


def _tidy_streams() -> None:
    """Never crash on a character the console cannot show."""
    for stream in (sys.stdout, sys.stderr):
        reconfigure = getattr(stream, "reconfigure", None)
        if reconfigure is not None:
            try:
                reconfigure(errors="backslashreplace")
            except (OSError, ValueError):
                pass


def main(argv: Optional[List[str]] = None) -> int:
    _tidy_streams()
    parser = build_parser()
    try:
        args = parser.parse_args(argv)
    except SystemExit as stop:
        code = stop.code
        return code if isinstance(code, int) else (0 if code is None else 1)
    if not getattr(args, "func", None):
        parser.print_help(sys.stderr)
        return 2
    try:
        return args.func(args)
    except LeverageError as err:
        print("leverage: %s" % err, file=sys.stderr)
        return err.code
    except OSError as err:
        print("leverage: %s" % err, file=sys.stderr)
        return 1
    except KeyboardInterrupt:
        print("", file=sys.stderr)
        return 130
