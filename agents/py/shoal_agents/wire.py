"""Turns the Python SDK's message objects into the wire shape that the
TypeScript SDK yields and the recordings hold, so one fixture set serves
both languages. It works on the objects by class name and attribute and
imports nothing from the SDK, so it is tested with stand-ins."""

from __future__ import annotations

import dataclasses


def _plain(value):
    if dataclasses.is_dataclass(value) and not isinstance(value, type):
        return {
            f.name: _plain(getattr(value, f.name))
            for f in dataclasses.fields(value)
        }
    if isinstance(value, dict):
        return {k: _plain(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [_plain(v) for v in value]
    return value


def _block(block) -> dict:
    kind = type(block).__name__
    if kind == "TextBlock":
        return {"type": "text", "text": block.text}
    if kind == "ToolUseBlock":
        return {
            "type": "tool_use",
            "id": block.id,
            "name": block.name,
            "input": _plain(block.input),
        }
    if kind == "ToolResultBlock":
        out = {
            "type": "tool_result",
            "tool_use_id": block.tool_use_id,
            "content": _plain(block.content),
        }
        if block.is_error:
            out["is_error"] = True
        return out
    return {"type": "unknown", "class": kind}


def _content(content):
    if isinstance(content, str):
        return content
    return [_block(b) for b in content]


def _set(out: dict, message, names) -> dict:
    for name in names:
        value = getattr(message, name, None)
        if value is not None:
            out[name] = _plain(value)
    return out


def to_wire(message):
    """The wire dict for one SDK message, or None for a kind the
    recordings do not hold (stream events, rate-limit notices)."""
    kind = type(message).__name__
    if kind == "SystemMessage":
        return {
            "type": "system",
            "subtype": message.subtype,
            **_plain(message.data),
        }
    if kind == "AssistantMessage":
        body = {
            "role": "assistant",
            "content": _content(message.content),
        }
        _set(body, message, ["model", "usage"])
        out = {"type": "assistant", "message": body}
        return _set(out, message, ["parent_tool_use_id", "session_id", "uuid"])
    if kind == "UserMessage":
        out = {
            "type": "user",
            "message": {"role": "user", "content": _content(message.content)},
        }
        return _set(out, message, ["parent_tool_use_id", "uuid"])
    if kind == "ResultMessage":
        out = {"type": "result"}
        names = [
            "subtype",
            "duration_ms",
            "duration_api_ms",
            "is_error",
            "num_turns",
            "result",
            "stop_reason",
            "session_id",
            "total_cost_usd",
            "usage",
            "structured_output",
            "errors",
            "permission_denials",
            "uuid",
        ]
        return _set(out, message, names)
    return None
