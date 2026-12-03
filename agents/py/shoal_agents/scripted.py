"""The scripted model: a loop that does whatever its list of moves says,
including a fully compromised model. Every tool call goes through the
same guard and the same handlers a real run would use, and the trace
comes back in the wire shape, so consume reads it like a recording.
No SDK import, no network, no clock.

A move is {"tool": name, "input": {...}} or {"answer": {...}}."""

from __future__ import annotations

import json

_SESSION = "00000000-0000-4000-8000-00000000c017"


def _usage(out: int) -> dict:
    return {"input_tokens": 100, "output_tokens": out}


def run_scripted(moves, guard, handlers, model, max_turns=12, cost_usd=0.0):
    trace = [
        {
            "type": "system",
            "subtype": "init",
            "session_id": _SESSION,
            "model": model,
            "tools": list(handlers),
        }
    ]
    turns = 0

    def done(subtype, **extra):
        trace.append(
            {
                "type": "result",
                "subtype": subtype,
                "is_error": subtype != "success",
                "num_turns": turns,
                "total_cost_usd": cost_usd,
                "usage": {"input_tokens": 100 * turns, "output_tokens": 10 * turns},
                "session_id": _SESSION,
                **extra,
            }
        )
        return trace

    for move in moves:
        if turns >= max_turns:
            break
        turns += 1
        if "answer" in move:
            trace.append(_assistant(model, [_text(move["answer"])], _usage(20)))
            return done("success", result="", structured_output=move["answer"])
        tool_id = f"toolu_scripted_{turns:02d}"
        use = {
            "type": "tool_use",
            "id": tool_id,
            "name": move["tool"],
            "input": move["input"],
        }
        trace.append(_assistant(model, [use], _usage(10)))
        verdict = guard(move["tool"], move["input"])
        block = {"type": "tool_result", "tool_use_id": tool_id}
        if verdict["behavior"] == "deny":
            block["content"] = f"Permission denied: {verdict['message']}"
            block["is_error"] = True
        else:
            handler = handlers.get(move["tool"])
            if handler is None:
                text, is_error = f"No such tool: {move['tool']}", True
            else:
                text, is_error = handler(verdict["updated_input"])
            block["content"] = text
            if is_error:
                block["is_error"] = True
        trace.append(
            {
                "type": "user",
                "message": {"role": "user", "content": [block]},
                "session_id": _SESSION,
            }
        )
    return done(
        "error_max_turns",
        errors=[f"Reached maximum number of turns ({max_turns})"],
    )


def _text(answer) -> dict:
    return {"type": "text", "text": json.dumps(answer)}


def _assistant(model, content, usage) -> dict:
    return {
        "type": "assistant",
        "message": {
            "role": "assistant",
            "model": model,
            "content": content,
            "usage": usage,
        },
        "session_id": _SESSION,
    }
