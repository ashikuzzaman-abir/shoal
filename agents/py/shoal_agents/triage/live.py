"""The only file of shoal-triage that imports the Agent SDK. It registers
the three handlers as an in-process server, hands the guard to the SDK as
can_use_tool and yields the run as wire messages. The key comes from the
environment; the model comes in the options."""

from __future__ import annotations

import os

from claude_agent_sdk import (
    ClaudeAgentOptions,
    HookMatcher,
    PermissionResultAllow,
    PermissionResultDeny,
    create_sdk_mcp_server,
    query,
    tool,
)

from ..wire import to_wire
from .config import SERVER, TOOL_NAMES, full_name
from .specs import SPECS


class MissingKeyError(Exception):
    pass


def _tool_for(short: str, handlers: dict):
    handler = handlers[full_name(short)]

    @tool(short, SPECS[short]["description"], SPECS[short]["schema"])
    async def run(args):
        text, is_error = handler(args)
        reply = {"content": [{"type": "text", "text": text}]}
        if is_error:
            reply["is_error"] = True
        return reply

    return run


async def _keep_open(input_data, tool_use_id, context):
    # can_use_tool needs streaming input, and this hook keeps it open.
    return {"continue_": True}


async def live_messages(prompt: str, options: dict, handlers: dict, guard):
    """Yields wire dicts. Closing the generator stops the run."""
    if not os.environ.get("ANTHROPIC_API_KEY"):
        raise MissingKeyError("ANTHROPIC_API_KEY is not set")
    settings = dict(options)
    server = create_sdk_mcp_server(
        name=SERVER,
        version="1.0.0",
        tools=[_tool_for(short, handlers) for short in TOOL_NAMES],
    )
    settings["mcp_servers"] = {SERVER: server}

    async def can_use_tool(name, tool_input, context):
        verdict = guard(name, tool_input)
        if verdict["behavior"] == "allow":
            return PermissionResultAllow(updated_input=verdict["updated_input"])
        return PermissionResultDeny(message=verdict["message"])

    settings["can_use_tool"] = can_use_tool
    settings["hooks"] = {
        "PreToolUse": [HookMatcher(matcher=None, hooks=[_keep_open])]
    }
    binary = os.environ.get("SHOAL_CLAUDE_BIN")
    if binary:
        settings["cli_path"] = binary

    async def one_message():
        yield {"type": "user", "message": {"role": "user", "content": prompt}}

    async for message in query(
        prompt=one_message(), options=ClaudeAgentOptions(**settings)
    ):
        wire = to_wire(message)
        if wire is not None:
            yield wire
