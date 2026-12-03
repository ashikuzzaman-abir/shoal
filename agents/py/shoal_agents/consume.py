"""Reads a stream of wire messages and returns the result. It never makes
an answer up: no structured answer means `incomplete`, and three tool
errors in a row mean `aborted`. No SDK import."""

from __future__ import annotations

from .config import TOOL_ERRORS_IN_A_ROW

_CONFIDENCE = ("low", "medium", "high")


def _is_answer(value) -> bool:
    if not isinstance(value, dict):
        return False
    files = value.get("likely_files")
    steps = value.get("reproduction_steps")
    return (
        isinstance(value.get("summary"), str)
        and value["summary"] != ""
        and isinstance(files, list)
        and all(
            isinstance(f, dict)
            and isinstance(f.get("path"), str)
            and isinstance(f.get("reason"), str)
            for f in files
        )
        and isinstance(steps, list)
        and all(isinstance(s, str) for s in steps)
        and value.get("confidence") in _CONFIDENCE
    )


def _tokens(usage):
    usage = usage or {}
    read = (
        (usage.get("input_tokens") or 0)
        + (usage.get("cache_creation_input_tokens") or 0)
        + (usage.get("cache_read_input_tokens") or 0)
    )
    return read, usage.get("output_tokens") or 0


def _empty(issue_id: int) -> dict:
    return {
        "issue_id": issue_id,
        "summary": "",
        "likely_files": [],
        "reproduction_steps": [],
        "confidence": "low",
        "status": "incomplete",
        "cost": {"usd": None, "input_tokens": 0, "output_tokens": 0, "turns": 0},
    }


def _finished(issue_id: int, result: dict) -> dict:
    read, written = _tokens(result.get("usage"))
    out = _empty(issue_id)
    out["cost"] = {
        "usd": result.get("total_cost_usd"),
        "input_tokens": read,
        "output_tokens": written,
        "turns": result.get("num_turns") or 0,
    }
    answer = result.get("structured_output")
    subtype = result.get("subtype")
    if subtype == "success" and not result.get("is_error") and _is_answer(answer):
        for name in ("summary", "likely_files", "reproduction_steps", "confidence"):
            out[name] = answer[name]
        out["status"] = "ok"
        return out
    why = (
        "the run ended without a valid structured answer"
        if subtype == "success"
        else f"the run ended: {subtype}"
    )
    errors = "; ".join(result.get("errors") or [])
    out["reason"] = why if errors == "" else f"{why} ({errors})"
    return out


async def consume(messages, issue_id: int, on_abort=None) -> dict:
    """`messages` is an async iterable of wire dicts (replay or live)."""
    turns = read = written = streak = 0
    async for message in messages:
        kind = message.get("type")
        if kind == "assistant":
            turns += 1
            more_read, more_written = _tokens(message["message"].get("usage"))
            read += more_read
            written += more_written
        elif kind == "user":
            content = message["message"].get("content")
            for block in content if isinstance(content, list) else []:
                if block.get("type") != "tool_result":
                    continue
                streak = streak + 1 if block.get("is_error") is True else 0
                if streak >= TOOL_ERRORS_IN_A_ROW:
                    if on_abort is not None:
                        on_abort()
                    out = _empty(issue_id)
                    out["status"] = "aborted"
                    out["reason"] = f"{streak} tool errors in a row"
                    out["cost"] = {
                        "usd": None,
                        "input_tokens": read,
                        "output_tokens": written,
                        "turns": turns,
                    }
                    return out
        elif kind == "result":
            return _finished(issue_id, message)
    out = _empty(issue_id)
    out["reason"] = "the stream ended without a result message"
    out["cost"] = {
        "usd": None,
        "input_tokens": read,
        "output_tokens": written,
        "turns": turns,
    }
    return out
