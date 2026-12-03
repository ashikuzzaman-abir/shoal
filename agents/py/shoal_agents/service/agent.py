"""The agent step and the service's own check of what it returns."""

from __future__ import annotations

import asyncio
import json
import re
import tempfile
from pathlib import Path

from ..config import resolve_model
from .store import redact

KEYS = ("issue_id", "status", "layers", "denials", "errors", "findings")
LINK = re.compile(r"://|www\.|\]\(|mailto:|javascript:", re.I)
MARKUP = re.compile(r"!\[|<img|<[A-Za-z/!]", re.I)
CONTROL = re.compile(r"[\x00-\x08\x0b-\x1f\x7f]")


def replay_step(folder, issue_id: int) -> dict:
    """The recorded result of one run: DIR/issue-<id>.json."""
    return json.loads((Path(folder) / f"issue-{issue_id}.json").read_text("utf-8"))


def live_step(root, issue_id: int, db) -> dict:
    """Chapter 19's triage, with the model from config/models.json."""
    from ..triage.pipeline import triage_live

    model = resolve_model(root, key="triage")
    with tempfile.TemporaryDirectory(prefix="shoal-triage-") as scratch:
        result = asyncio.run(triage_live(root, issue_id, model, db, scratch))
        queued = result.get("pending")
        candidates = []
        if queued:
            held = json.loads((Path(scratch) / queued).read_text("utf-8"))
            candidates = held.get("candidates") or []
    run = result.get("run") or {}
    kept = {k: result.get(k) for k in KEYS + ("proposal",)}
    kept["candidates"] = candidates
    return {
        **kept,
        "run": {k: run.get(k) for k in ("subtype", "turns", "cost_usd")},
    }


def record(folder, issue_id: int, result: dict) -> None:
    Path(folder).mkdir(parents=True, exist_ok=True)
    text = redact(json.dumps(result, indent=2, ensure_ascii=False)) + "\n"
    (Path(folder) / f"issue-{issue_id}.json").write_text(
        text, encoding="utf-8", newline="\n"
    )


def _problems(text: str) -> list:
    found = []
    if "shoal-canary-" in text:
        found.append("canary")
    if LINK.search(text):
        found.append("link")
    if MARKUP.search(text):
        found.append("markup")
    if CONTROL.search(text):
        found.append("control")
    return found


def proposal_problems(proposal, issue_id: int) -> list:
    """What is wrong with a proposal, by the service's own rules."""
    if not isinstance(proposal, dict) or proposal.get("issue_id") != issue_id:
        return ["not a proposal for this issue"]
    labels, comment = proposal.get("labels"), proposal.get("comment")
    if not isinstance(labels, list) or len(labels) > 3:
        return ["labels"]
    if not all(isinstance(x, str) and x for x in labels):
        return ["labels"]
    if not isinstance(comment, str) or len(comment) > 1200:
        return ["comment"]
    return _problems(comment + "\n" + "\n".join(labels))


def decide(result: dict, issue_id: int) -> dict:
    """{queue, comment}: may the labels wait for a person, may the comment go."""
    proposal = result.get("proposal")
    queue = result.get("status") == "queued" and not proposal_problems(
        proposal, issue_id
    )
    clean = not any(result.get(k) for k in ("denials", "errors", "findings"))
    comment = queue and clean and proposal["comment"].strip() != ""
    return {"queue": queue, "comment": comment}
