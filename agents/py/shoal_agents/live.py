"""The only file that imports the Agent SDK. It runs the agent for real:
the key comes from the environment, the model from the options."""

from __future__ import annotations

import os

from claude_agent_sdk import ClaudeAgentOptions, query

from .wire import to_wire


class MissingKeyError(Exception):
    pass


async def live_messages(prompt: str, options: dict):
    """Yields wire dicts. Closing the generator stops the run."""
    if not os.environ.get("ANTHROPIC_API_KEY"):
        raise MissingKeyError("ANTHROPIC_API_KEY is not set")
    settings = dict(options)
    # An installed `claude` can stand in for the SDK's bundled binary.
    binary = os.environ.get("SHOAL_CLAUDE_BIN")
    if binary:
        settings["cli_path"] = binary
    async for message in query(
        prompt=prompt, options=ClaudeAgentOptions(**settings)
    ):
        wire = to_wire(message)
        if wire is not None:
            yield wire
