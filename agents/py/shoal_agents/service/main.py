"""shoal-triage-service, the command line of docs/specs/triage-service.md.

    intake --payload FILE --signature HEADER --delivery ID
    work --once [--replay DIR] [--db FILE] [--drafts DIR] [--record DIR]
    kill [on|off]    status --json    serve [--port N] [--host ADDR]

Every command also takes --state DIR, --config FILE and --now ISO."""

from __future__ import annotations

import json
import os
import sys
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace

from ..config import repo_root
from . import store
from .config import (
    DEFAULT_PORT,
    LOOPBACK,
    STATE_DIR,
    format_time,
    load_config,
    parse_time,
)
from .verify import intake
from .worker import work_once

USAGE = (
    "usage: shoal-triage-service intake --payload FILE --signature HEADER "
    "--delivery ID\n"
    "       shoal-triage-service work --once [--replay DIR] [--db FILE]\n"
    "       shoal-triage-service kill [on|off] | status --json | serve [--port N]\n"
    "       (all: [--state DIR] [--config FILE] [--now ISO])\n"
)
VALUES = ("state", "config", "now", "payload", "signature", "delivery", "replay",
          "db", "drafts", "record", "port", "host")  # fmt: skip
FLAGS = ("once", "json")


def parse(argv):
    if not argv or argv[0] not in ("intake", "work", "kill", "status", "serve"):
        return "give a command: intake, work, kill, status or serve"
    args = SimpleNamespace(command=argv[0], words=[], **dict.fromkeys(VALUES),
                           **dict.fromkeys(FLAGS, False))  # fmt: skip
    i = 1
    while i < len(argv):
        name = argv[i][2:] if argv[i].startswith("--") else None
        if name in FLAGS:
            setattr(args, name, True)
        elif name in VALUES:
            i += 1
            if i >= len(argv):
                return f"--{name} needs a value"
            setattr(args, name, argv[i])
        elif argv[i].startswith("-"):
            return f"unknown option {argv[i]}"
        else:
            args.words.append(argv[i])
        i += 1
    return args


def _need(args, *names):
    for name in names:
        if getattr(args, name) is None:
            return f"--{name} is required"
    return None


def _print(obj) -> None:
    sys.stdout.write(store.redact(json.dumps(obj)) + "\n")
    sys.stdout.flush()


def main(argv) -> int:
    args = parse(argv)
    if isinstance(args, str):
        sys.stderr.write(f"{args}\n{USAGE}")
        return 2
    try:
        return _run(args)
    except Exception as err:  # noqa: BLE001 - one line, exit 2
        sys.stderr.write(f"shoal-triage-service: {err}\n")
        return 2


def _run(args) -> int:
    root = repo_root()
    state = Path(args.state) if args.state else root / STATE_DIR
    clock = format_time(
        parse_time(args.now) if args.now else datetime.now(timezone.utc)
    )
    cfg = load_config(root, args.config)
    secret = os.environ.get("SHOAL_WEBHOOK_SECRET", "")
    problem = None
    if args.command == "intake":
        problem = _need(args, "payload", "signature", "delivery")
    if args.command in ("intake", "serve") and not secret:
        problem = "SHOAL_WEBHOOK_SECRET is not set"
    if args.command == "work":
        if not args.once:
            problem = "work needs --once"
        elif not args.replay and not os.environ.get("ANTHROPIC_API_KEY"):
            problem = (
                "without --replay the agent step is live: set ANTHROPIC_API_KEY"
            )
    if args.command == "kill" and args.words not in ([], ["on"], ["off"]):
        problem = "kill takes on, off or nothing"
    if args.command == "status" and not args.json:
        problem = "status needs --json"
    host = args.host or LOOPBACK
    if args.command == "serve" and host != LOOPBACK:
        if os.environ.get("SHOAL_SERVICE_IN_CONTAINER") != "1":
            problem = f"serve binds {LOOPBACK} only"
    if problem:
        sys.stderr.write(f"{problem}\n{USAGE}")
        return 2
    db = store.open_store(state)
    try:
        if args.command == "intake":
            body = Path(args.payload).read_bytes()
            reply = intake(db, state, cfg, secret, body, args.signature,
                           args.delivery, clock)  # fmt: skip
            _print(reply)
            return 1 if reply["result"] == "rejected" else 0
        if args.command == "kill":
            if args.words:
                store.set_kill(db, args.words[0] == "on")
            _print({"kill": "on" if store.kill_is_on(db) else "off"})
            return 0
        if args.command == "status":
            _print(status(db, state, cfg, clock))
            return 0
        if args.command == "work":
            run = SimpleNamespace(
                root=root, state=state, cfg=cfg, now=clock, store=db, db=args.db,
                replay=args.replay, record=args.record,
                drafts=args.drafts or args.replay or state / "drafts",
            )  # fmt: skip
            reply, code = work_once(run)
            _print(reply)
            return code
    finally:
        db.close()
    from .server import serve

    port = DEFAULT_PORT if args.port is None else int(args.port)
    return serve(state, cfg, secret, host, port)


def status(db, state, cfg, clock) -> dict:
    spent = store.cost_today(db, clock)
    held = None
    if store.kill_is_on(db):
        held = "kill-switch"
    elif spent >= cfg["daily_cap_usd"]:
        held = "cost-envelope"

    def ids(folder, pattern):
        base = Path(state) / folder
        return sorted(int(p.stem.split("-")[-1]) for p in base.glob(pattern))

    return {
        "kill_switch": store.kill_is_on(db),
        "held_by": held,
        "jobs": store.job_counts(db),
        "cost_today_usd": spent,
        "daily_cap_usd": cfg["daily_cap_usd"],
        "pending_labels": ids("pending", "*.json"),
        "prs": ids("prs", "issue-*"),
    }
