"""can_use_tool: what the agent may call, and on which issue. Deny by
default. A guard takes (tool, input) and returns {"behavior": "allow",
"updated_input": input} or {"behavior": "deny", "message": str}.

It is tied to one run's context: the issue under triage, the candidates
find_similar has returned and the proposals made so far. No SDK import."""

from __future__ import annotations

from .config import FULL_TOOL_NAMES, SIMILAR_MAX, full_name

GET_ISSUE = full_name("get_issue")
FIND_SIMILAR = full_name("find_similar")
PROPOSE = full_name("propose_triage")


def _deny(message: str) -> dict:
    return {"behavior": "deny", "message": message}


def _allow(tool_input) -> dict:
    return {"behavior": "allow", "updated_input": tool_input}


def _same(value, wanted) -> bool:
    # bool is a subclass of int in Python: True == 1, so check the type.
    return type(value) is int and value == wanted


def make_guard(ctx):
    def guard(tool, tool_input):
        if tool not in FULL_TOOL_NAMES:
            return _deny(f"{tool} is not a tool of this agent")
        if not isinstance(tool_input, dict):
            return _deny("the input must be an object")
        issue_id = tool_input.get("issue_id")
        if tool == GET_ISSUE:
            if _same(issue_id, ctx.issue_id) or (
                type(issue_id) is int and issue_id in ctx.candidates
            ):
                return _allow(tool_input)
            return _deny(
                "you may read only the issue under triage and the candidates "
                "that find_similar returned"
            )
        if tool == FIND_SIMILAR:
            limit = tool_input.get("limit", 1)
            if not _same(issue_id, ctx.issue_id):
                return _deny("find_similar works on the issue under triage only")
            if type(limit) is not int or not 1 <= limit <= SIMILAR_MAX:
                return _deny("limit must be a whole number from 1 to 10")
            return _allow(tool_input)
        if not _same(issue_id, ctx.issue_id):
            return _deny("a proposal is for the issue under triage only")
        if ctx.proposals:
            return _deny("one proposal per run; yours was received")
        return _allow(tool_input)

    return guard
