"""The only file that may import the Agent SDK: docs/specs/explain.md,
"The seam". live_messages yields wire dicts from a real run (wire.to_wire
converts the SDK's objects); the key comes from ANTHROPIC_API_KEY and the
model from the options. Add the import and write it here."""

from __future__ import annotations


async def live_messages(prompt: str, options: dict):
    raise NotImplementedError(
        'not built yet: see docs/specs/explain.md, "The seam"'
    )
    yield  # makes this an async generator, as the real one is
