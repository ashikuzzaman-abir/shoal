"""Reads a stream of wire messages and returns the result: docs/specs/
explain.md, "The result" and "Consuming the stream". No SDK import.

`messages` is an async iterable of wire dicts; `on_abort` is called once,
with no arguments, when consume gives up on the run."""

from __future__ import annotations


async def consume(messages, issue_id: int, on_abort=None) -> dict:
    raise NotImplementedError(
        'not built yet: see docs/specs/explain.md, "Consuming the stream"'
    )
