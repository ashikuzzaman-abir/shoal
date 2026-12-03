"""Reads recordings (fixtures/recorded/ch17/*.jsonl, one wire message per
line) and writes them. No SDK import."""

from __future__ import annotations

import json
from pathlib import Path


def read_recording(path) -> list:
    out = []
    text = Path(path).read_text("utf-8")
    for number, line in enumerate(text.splitlines(), start=1):
        if line.strip() == "":
            continue
        try:
            out.append(json.loads(line))
        except ValueError:
            raise ValueError(f"{path}, line {number}: not JSON") from None
    return out


async def replay(path):
    """The same messages as a stream, the way live.py gives them."""
    for message in read_recording(path):
        yield message


def sanitise(line: str, root) -> str:
    """Absolute paths of this machine never go into a recording: the
    checkout folder becomes <repo>, written with forward slashes."""
    forward = str(root).replace("\\", "/").rstrip("/")
    escaped = forward.replace("/", "\\\\")
    return line.replace(escaped, "<repo>").replace(forward, "<repo>")


INIT_KEYS = (
    "type",
    "subtype",
    "cwd",
    "session_id",
    "tools",
    "model",
    "permissionMode",
    "claude_code_version",
    "uuid",
)


def trim_init(message):
    """The SDK's init message lists the machine's skills, commands and
    plugins; a recording keeps only the fields that identify the run."""
    if message.get("type") == "system" and message.get("subtype") == "init":
        return {k: message[k] for k in INIT_KEYS if k in message}
    return message


async def record_to(stream, path, root):
    """Passes a stream through and writes each message to `path`."""
    with open(path, "w", encoding="utf-8", newline="\n") as out:
        async for message in stream:
            out.write(sanitise(json.dumps(trim_init(message)), root) + "\n")
            out.flush()
            yield message
