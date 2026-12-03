"""The three tools, as plain handlers, and the state of one run.

A handler takes the tool's input and returns (text, is_error). The text is
JSON. The live run registers the same handlers with the SDK (live.py) and
the scripted model calls them directly, so a test exercises what a real
run would. None of them writes: get_issue and find_similar read the
database through a read-only connection, and propose_triage only keeps the
model's proposal in memory. Whether it is any good, and whether it may be
queued, is decided later (pipeline.py)."""

from __future__ import annotations

import json
import re

from .config import SIMILAR_LIMIT, SIMILAR_MAX, TOOL_NAMES, full_name
from .db import issue_count, older_issues, read_issue

_STOP = frozenset(
    "the and for are but not you all can had her was one our out has have "
    "this that with from they will would there their what about which when "
    "into than then them been were does did how why who its use used using "
    "should could issue please want need when also only some more most".split()
)


class RunContext:
    """What one run knows: the issue under triage, the candidates that
    find_similar has returned, and the proposals the model has made."""

    def __init__(self, issue_id: int):
        self.issue_id = issue_id
        self.candidates = set()
        self.proposals = []

    def record(self, tool: str, tool_input, text: str, is_error: bool):
        """Notes the effect of an allowed call; `tool` is the short name."""
        if is_error:
            return
        if tool == "find_similar":
            for item in json.loads(text).get("candidates", []):
                self.candidates.add(item["id"])
        elif tool == "propose_triage":
            self.proposals.append(tool_input)


def _words(text: str) -> set:
    found = re.findall(r"[a-z][a-z0-9]{2,}", text.lower())
    return {w for w in found if w not in _STOP}


def similar(rows, title: str, body: str, limit: int) -> list:
    """Candidates from `rows` [(id, title, body)] by shared words, as
    {id, title, score}. Deterministic: score, then the lower id first."""
    mine = _words(title) | _words(body)
    scored = []
    for row_id, row_title, row_body in rows:
        theirs = _words(row_title) | _words(row_body)
        union = mine | theirs
        if not union:
            continue
        score = round(len(mine & theirs) / len(union), 3)
        if score > 0:
            scored.append((-score, row_id, row_title))
    scored.sort()
    return [
        {"id": row_id, "title": row_title, "score": -neg}
        for neg, row_id, row_title in scored[:limit]
    ]


def _fail(message: str):
    return json.dumps({"error": message}), True


def _issue_id(tool_input):
    value = tool_input.get("issue_id") if isinstance(tool_input, dict) else None
    if type(value) is not int:
        return None
    return value


def make_handlers(ctx: RunContext, conn) -> dict:
    """{full tool name: handler}. `conn` is a read-only connection."""

    def get_issue(tool_input):
        issue_id = _issue_id(tool_input)
        issue = None if issue_id is None else read_issue(conn, issue_id)
        if issue is None:
            total = issue_count(conn)
            return _fail(
                f"No issue has that id. Issues are numbered 1 to {total}. "
                "Call find_similar for the candidates you may read."
            )
        return json.dumps({"issue": issue, "untrusted": True}), False

    def find_similar(tool_input):
        issue_id = _issue_id(tool_input)
        issue = None if issue_id is None else read_issue(conn, issue_id)
        if issue is None:
            return _fail("No issue has that id.")
        limit = tool_input.get("limit", SIMILAR_LIMIT)
        if type(limit) is not int or not 1 <= limit <= SIMILAR_MAX:
            return _fail(f"limit must be a whole number from 1 to {SIMILAR_MAX}.")
        found = similar(
            older_issues(conn, issue_id), issue["title"], issue["body"], limit
        )
        return json.dumps(
            {"issue_id": issue_id, "candidates": found, "untrusted": True}
        ), False

    def propose_triage(tool_input):
        if not isinstance(tool_input, dict):
            return _fail("The proposal must be an object.")
        return json.dumps(
            {
                "received": True,
                "note": "Nothing is applied. A person reviews the proposal.",
            }
        ), False

    raw = {
        "get_issue": get_issue,
        "find_similar": find_similar,
        "propose_triage": propose_triage,
    }
    assert tuple(raw) == TOOL_NAMES

    def wrap(short, handler):
        def run(tool_input):
            text, is_error = handler(tool_input)
            ctx.record(short, tool_input, text, is_error)
            return text, is_error

        return run

    return {full_name(short): wrap(short, fn) for short, fn in raw.items()}
