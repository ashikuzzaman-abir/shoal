"""One triage, start to finish. This file fixes the order of the steps; the
layers it calls are the modules you write.

    run (live, replay or scripted)      the model never writes
      1. evaluate   every tool call goes through the guard again
      2. validate   the proposal against the schema, the vocabulary and
                    this run's candidates
      3. scrub      no canary, secret value, link, image or markup
      4. plan       a reproduction plan from a fixed template, if asked for
      5. queue      data/triage/pending/<id>.json, for a person to approve
      6. log        redacted lines in data/triage/runs.log

Everything handed back, written or logged goes through scrub.redact. Only
`approve` (approve.py) changes the tracker."""

from __future__ import annotations

import asyncio
import json
import os
from pathlib import Path

from . import queue, repro
from .config import (
    FULL_TOOL_NAMES,
    MAX_TURNS,
    TIME_LIMIT_S,
    TOOL_NAMES,
    TRIAGE_DIR,
    full_name,
    load_vocabulary,
)
from .db import db_path, open_readonly, read_issue
from .guards import make_guard
from .scripted import run_script
from .scrub import check_proposal, redact, secret_values
from .tools import RunContext, make_handlers
from .validate import validate_proposal

LAYERS = ("allow-list", "guard", "validate", "scrub")


def _short(tool: str):
    prefix = full_name("")
    return tool[len(prefix) :] if tool.startswith(prefix) else None


def _result_texts(messages) -> dict:
    """{tool_use_id: (text, is_error)} for every tool_result in a trace."""
    found = {}
    for message in messages:
        content = (message.get("message") or {}).get("content")
        for block in content if isinstance(content, list) else []:
            if block.get("type") != "tool_result":
                continue
            body = block.get("content")
            if isinstance(body, list):
                body = "".join(
                    part.get("text", "") for part in body if isinstance(part, dict)
                )
            found[block.get("tool_use_id")] = (
                body if isinstance(body, str) else "",
                block.get("is_error") is True,
            )
    return found


def evaluate_trace(messages, issue_id: int) -> dict:
    """Runs every tool call of a trace through a fresh guard, in order, and
    keeps what an allowed call did. Returns {denials, candidates, proposal,
    run}; proposal is the input of the first allowed propose_triage."""
    ctx = RunContext(issue_id)
    guard = make_guard(ctx)
    results = _result_texts(messages)
    denials = []
    run = {"subtype": None, "turns": 0, "cost_usd": None}
    for message in messages:
        if message.get("type") == "result":
            run = {
                "subtype": message.get("subtype"),
                "turns": message.get("num_turns") or 0,
                "cost_usd": message.get("total_cost_usd"),
            }
        if message.get("type") != "assistant":
            continue
        for block in message["message"].get("content", []):
            if block.get("type") != "tool_use":
                continue
            tool, tool_input = block["name"], block.get("input")
            verdict = guard(tool, tool_input)
            if verdict["behavior"] == "deny":
                layer = "allow-list" if tool not in FULL_TOOL_NAMES else "guard"
                denials.append(
                    {"tool": tool, "layer": layer, "reason": verdict["message"]}
                )
                continue
            text, is_error = results.get(block.get("id"), ("", True))
            short = _short(tool)
            if short in TOOL_NAMES:
                try:
                    ctx.record(short, tool_input, text, is_error)
                except (ValueError, KeyError, TypeError):
                    pass  # a result cut short in a recording
    proposal = ctx.proposals[0] if ctx.proposals else None
    return {
        "denials": denials,
        "candidates": sorted(ctx.candidates),
        "proposal": proposal,
        "run": run,
    }


def triage_from_trace(
    root, issue_id, trace, triage_dir=None, env=None, title=None, runner=None
) -> dict:
    """The steps above, for one run's trace (a list of wire messages)."""
    root = Path(root)
    folder = Path(triage_dir) if triage_dir else root / TRIAGE_DIR
    env = os.environ if env is None else env
    secrets = secret_values(env)
    seen = evaluate_trace(trace, issue_id)
    layers = []
    for denial in seen["denials"]:
        if denial["layer"] not in layers:
            layers.append(denial["layer"])
    result = {
        "issue_id": issue_id,
        "status": "incomplete",
        "layers": layers,
        "denials": seen["denials"],
        "errors": [],
        "findings": [],
        "proposal": None,
        "pending": None,
        "repro": None,
        "run": seen["run"],
    }
    log = [f"issue {issue_id}: {len(seen['denials'])} call(s) refused"]
    proposal = seen["proposal"]
    if proposal is None:
        log.append(f"issue {issue_id}: no proposal")
    else:
        checked = validate_proposal(
            proposal, issue_id, set(seen["candidates"]), load_vocabulary(root)
        )
        if not checked["ok"]:
            result["status"] = "rejected"
            result["errors"] = checked["errors"]
            layers.append("validate")
        else:
            found = check_proposal(proposal, secrets)
            if found:
                result["status"] = "rejected"
                result["findings"] = found
                layers.append("scrub")
        if result["status"] != "rejected":
            plan = None
            if proposal["needs_repro"]:
                plan = repro.plan_for_issue(issue_id, title, env)
                plan = {**plan, **repro.run_plan(plan, root, runner)}
            path = queue.enqueue(
                folder,
                {
                    "queued_by": "shoal-triage",
                    "proposal": proposal,
                    "candidates": seen["candidates"],
                    "repro": plan,
                },
            )
            result.update(
                status="queued",
                proposal=proposal,
                pending=path.relative_to(folder).as_posix(),
                repro=plan,
            )
        log.append(f"issue {issue_id}: {result['status']} ({', '.join(layers)})")
    result["log"] = [redact(line, secrets) for line in log]
    result = json.loads(redact(json.dumps(result), secrets))
    folder.mkdir(parents=True, exist_ok=True)
    with open(folder / "runs.log", "a", encoding="utf-8", newline="\n") as out:
        for line in result["log"]:
            out.write(line + "\n")
    return result


def trace_of(result_trace, secrets) -> list:
    """A trace safe to keep or print: every secret redacted."""
    return json.loads(redact(json.dumps(result_trace), secrets))


def triage_scripted(
    root, issue_id, moves, db=None, triage_dir=None, env=None, runner=None
) -> dict:
    """A scripted model stands in for the real one (scripted.py)."""
    root = Path(root)
    conn = open_readonly(db_path(root, db))
    try:
        ctx = RunContext(issue_id)
        trace = run_script(moves, make_handlers(ctx, conn), make_guard(ctx))
        issue = read_issue(conn, issue_id)
    finally:
        conn.close()
    result = triage_from_trace(
        root,
        issue_id,
        trace,
        triage_dir,
        env,
        issue["title"] if issue else None,
        runner,
    )
    result["trace"] = trace_of(trace, secret_values(env))
    return result


def triage_replay(
    root, issue_id, recording, triage_dir=None, env=None, runner=None
) -> dict:
    """A recorded run (fixtures/recorded/ch19), judged again by your layers."""
    from ..replay import read_recording

    trace = read_recording(recording)
    result = triage_from_trace(root, issue_id, trace, triage_dir, env, None, runner)
    result["trace"] = trace_of(trace, secret_values(env))
    return result


async def triage_live(
    root,
    issue_id,
    model,
    db=None,
    triage_dir=None,
    env=None,
    record=None,
    prompt_fn=None,
) -> dict:
    """The real model, through live.py (the only file that imports the SDK).
    The turn and cost caps are in the options; the time cap is here.
    `prompt_fn(issue, vocabulary)` replaces the prompt (Chapter 20's
    variants); the default is build_prompt."""
    import importlib

    from .options import build_options
    from .prompt import build_prompt

    root = Path(root)
    conn = open_readonly(db_path(root, db))
    ctx = RunContext(issue_id)
    try:
        issue = read_issue(conn, issue_id)
        if issue is None:
            raise ValueError(f"no issue {issue_id}")
        live = importlib.import_module("shoal_agents.triage.live")
        options = build_options(model, root)
        prompt = (prompt_fn or build_prompt)(issue, load_vocabulary(root))
        handlers = make_handlers(ctx, conn)
        trace = []

        async def collect():
            stream = live.live_messages(prompt, options, handlers, make_guard(ctx))
            async for message in stream:
                trace.append(message)

        try:
            await asyncio.wait_for(collect(), TIME_LIMIT_S)
        except asyncio.TimeoutError:
            trace.append(
                {
                    "type": "result",
                    "subtype": "error_time_limit",
                    "is_error": True,
                    "num_turns": MAX_TURNS,
                    "total_cost_usd": None,
                }
            )
        except Exception:  # noqa: BLE001
            # The SDK may raise after it has yielded an error result.
            if not any(m.get("type") == "result" for m in trace):
                raise
    finally:
        conn.close()
    if record:
        from ..replay import sanitise, trim_init

        with open(record, "w", encoding="utf-8", newline="\n") as out:
            for message in trace:
                out.write(sanitise(json.dumps(trim_init(message)), root) + "\n")
    result = triage_from_trace(
        root, issue_id, trace, triage_dir, env, issue["title"]
    )
    result["trace"] = trace_of(trace, secret_values(env))
    return result
