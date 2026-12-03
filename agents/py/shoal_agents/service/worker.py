"""work --once: take one job, run it through the gates, write back what is
allowed. The order of the steps is docs/specs/triage-service.md, "work"."""

from __future__ import annotations

import json
import subprocess
from datetime import timedelta
from pathlib import Path

from ..triage import queue
from ..triage.shoalcli import shoal_command
from . import agent, store
from .bundle import make_bundle
from .config import GOOD_FIRST_FIX, format_time, parse_time


def shoal(run, *args) -> str:
    """One call of the shoal CLI, as an argument list; its output, or an error."""
    argv = [*shoal_command(run.root), *args]
    done = subprocess.run(
        argv, cwd=run.root, capture_output=True, text=True, encoding="utf-8"
    )
    if done.returncode != 0:
        raise RuntimeError(f"shoal {args[0]} failed: {done.stderr.strip()[:200]}")
    return done.stdout


def _db_args(run) -> list:
    return ["--db", str(run.db)] if run.db else []


def read_issue(run, issue_id: int) -> dict:
    return json.loads(shoal(run, "show", str(issue_id), "--json", *_db_args(run)))


def _hold(reason):
    return {"result": "held", "reason": reason}, 0


def work_once(run) -> tuple:
    """(reply object, exit code)."""
    db, cfg, now = run.store, run.cfg, run.now
    if store.kill_is_on(db):
        return _hold("kill-switch")
    if store.cost_today(db, now) >= cfg["daily_cap_usd"]:
        return _hold("cost-envelope")
    job = store.next_job(db, now)
    if job is None:
        return {"result": "idle"}, 0
    trace, attempts = job["delivery_id"], job["attempts"] + 1
    try:
        outcome = _job(run, job)
    except Exception as err:  # noqa: BLE001 - any failure costs one attempt
        message = store.redact(str(err))[:200]
        dead = attempts >= cfg["max_attempts"]
        wait = cfg["backoff_seconds"][
            min(attempts, len(cfg["backoff_seconds"])) - 1
        ]
        later = format_time(parse_time(now) + timedelta(seconds=wait))
        store.update_job(
            db,
            job["id"],
            now,
            attempts=attempts,
            last_error=message,
            status="dead" if dead else "retry",
            next_attempt_at=None if dead else later,
        )
        step = "dead" if dead else "retry"
        store.log(run.state, now, trace, step, job=job["id"], error=message)
        return {
            "result": step,
            "job": job["id"],
            "attempts": attempts,
            "error": message,
        }, 1
    store.update_job(
        db,
        job["id"],
        now,
        attempts=attempts,
        status="done",
        outcome=outcome,
        next_attempt_at=None,
        last_error=None,
    )
    store.log(run.state, now, trace, "done", job=job["id"], outcome=outcome)
    return {"result": "done", "job": job["id"], "outcome": outcome}, 0


def _job(run, job) -> str:
    issue_id, trace, now = job["issue_id"], job["delivery_id"], run.now
    ctx = {"job": job["id"], "issue": issue_id}
    issue = read_issue(run, issue_id)
    if run.replay:
        result = agent.replay_step(run.replay, issue_id)
    else:
        result = agent.live_step(run.root, issue_id, run.db)
    if run.record:
        agent.record(run.record, issue_id, result)
    cost = (result.get("run") or {}).get("cost_usd")
    cost = cost if isinstance(cost, (int, float)) else 0
    store.add_cost(run.store, job["id"], now, cost)
    store.log(
        run.state,
        now,
        trace,
        "agent",
        status=result.get("status"),
        cost_usd=cost,
        **ctx,
    )
    decision = agent.decide(result, issue_id)
    if GOOD_FIRST_FIX in issue.get("labels", []):
        draft = Path(run.drafts) / f"fix-{issue_id}.diff"
        if draft.is_file():
            patch = draft.read_text("utf-8")
            checks = make_bundle(
                run.root, run.state, run.cfg, issue_id, issue["title"], patch
            )
            store.log(
                run.state, now, trace, "draft", passed=checks["passed"], **ctx
            )
        else:
            store.log(run.state, now, trace, "draft", passed=None, **ctx)
    proposal = result.get("proposal")
    if decision["queue"]:
        kept = dict(
            proposal, comment="" if decision["comment"] else proposal["comment"]
        )
        queue.enqueue(
            Path(run.state),
            {
                "queued_by": "shoal-triage-service",
                "proposal": kept,
                "candidates": result.get("candidates") or [],
                "repro": None,
                "comment_posted": decision["comment"],
            },
        )
        store.log(
            run.state, now, trace, "labels", waiting=len(kept["labels"]), **ctx
        )
    if decision["comment"]:
        shoal(
            run,
            "comment",
            "--author",
            "shoal-triage",
            *_db_args(run),
            "--",
            str(issue_id),
            proposal["comment"],
        )
        store.log(run.state, now, trace, "comment", **ctx)
        return "commented"
    if decision["queue"]:
        return "pending-only"
    return "no-proposal" if proposal is None else "rejected"
