"""A Python client for Shoal's MCP server (docs/specs/agent-tools.md).

It starts the Chapter 12 server (mcp/src/server.ts) over stdio, lists its
tools and calls them, on the official `mcp` package. Needs Python 3.10 or
newer and the extra: python -m pip install ./agents/py[mcp]

Command line, from the repository root:

    npm run mcp:client:py -- tools
    npm run mcp:client:py -- search "export" [--limit N]
    npm run mcp:client:py -- get 12
    npm run mcp:client:py -- call get_issue '{"id": 12}'

Add --db FILE to use another database (the default is the server's own,
data/shoal.db) and --writes to switch the server's write tool on.

A tool that fails comes back as a ToolResult with ok False, never as an
exception, so an agent loop can read the message and go on. Only a server
that cannot start or dies raises McpClientError.
"""

from __future__ import annotations

import asyncio
import json
import shutil
import sys
from contextlib import asynccontextmanager
from dataclasses import dataclass
from pathlib import Path

INSTALL_HINT = (
    "the mcp package is not installed. It needs Python 3.10 or newer: "
    "python -m pip install ./agents/py[mcp]"
)

try:
    from mcp import ClientSession, MCPError, StdioServerParameters
    from mcp.client.stdio import get_default_environment, stdio_client
except ImportError as err:  # pragma: no cover - depends on the machine
    raise ImportError(INSTALL_HINT) from err

ROOT = Path(__file__).resolve().parents[3]
SERVER = "mcp/src/server.ts"


class McpClientError(Exception):
    """The server could not be started or stopped answering."""


@dataclass
class ToolInfo:
    name: str
    description: str
    read_only: bool


@dataclass
class ToolResult:
    ok: bool
    text: str

    @property
    def data(self):
        """The text parsed as JSON, or None when it is not JSON."""
        try:
            return json.loads(self.text)
        except ValueError:
            return None


def _params(root: Path, db: str | None, writes: bool) -> StdioServerParameters:
    node = shutil.which("node")
    if node is None:
        raise McpClientError("node was not found on PATH; Shoal's server needs it")
    env = get_default_environment()
    env["SHOAL_QUIET"] = "1"
    env["SHOAL_MCP_ALLOW_WRITES"] = "1" if writes else "0"
    if db is not None:
        env["SHOAL_DB"] = str(db)
    return StdioServerParameters(
        command=node, args=["--import", "tsx", SERVER], cwd=root, env=env
    )


class Session:
    """One running server. Made by open_session."""

    def __init__(self, session: ClientSession):
        self._session = session

    async def list_tools(self) -> list[ToolInfo]:
        listed = await self._session.list_tools()
        return [
            ToolInfo(
                name=t.name,
                description=t.description or "",
                read_only=bool(t.annotations and t.annotations.read_only_hint),
            )
            for t in listed.tools
        ]

    async def call_tool(self, name: str, args: dict | None = None) -> ToolResult:
        try:
            result = await self._session.call_tool(name, args or {})
        except MCPError as err:
            return ToolResult(ok=False, text=str(err))
        blocks = getattr(result, "content", None) or []
        text = "\n".join(getattr(b, "text", "") or "" for b in blocks)
        return ToolResult(ok=not getattr(result, "is_error", False), text=text)


@asynccontextmanager
async def open_session(root=None, db=None, writes=False):
    """Start the server, initialise the session, and stop the server after."""
    params = _params(Path(root) if root else ROOT, db, writes)
    try:
        async with stdio_client(params) as (read, write):
            async with ClientSession(read, write) as session:
                await session.initialize()
                yield Session(session)
    except OSError as err:
        raise McpClientError(f"could not start the server: {err}") from err


def list_tools(root=None, db=None, writes=False) -> list[ToolInfo]:
    async def run():
        async with open_session(root, db, writes) as s:
            return await s.list_tools()

    return asyncio.run(run())


def call_tool(name, args=None, *, root=None, db=None, writes=False) -> ToolResult:
    """One call on a fresh server. For several calls use open_session."""

    async def run():
        async with open_session(root, db, writes) as s:
            return await s.call_tool(name, args)

    return asyncio.run(run())


USAGE = (
    "usage: mcp_client tools | search WORDS [--limit N] | get ID | "
    "call NAME JSON [--db FILE] [--writes]\n"
)


def _options(argv: list[str]):
    db, writes, limit, words = None, False, None, []
    it = iter(argv)
    for a in it:
        if a == "--db":
            db = next(it, None)
        elif a == "--writes":
            writes = True
        elif a == "--limit":
            limit = next(it, None)
        else:
            words.append(a)
    return words, db, writes, limit


def main(argv: list[str]) -> int:
    words, db, writes, limit = _options(argv)
    if not words:
        sys.stderr.write(USAGE)
        return 2
    command, rest = words[0], words[1:]
    try:
        if command == "tools" and not rest:
            for t in list_tools(db=db, writes=writes):
                mark = "read " if t.read_only else "write"
                print(f"{mark}  {t.name}: {t.description[:70]}")
            return 0
        if command == "search" and rest:
            args = {"query": " ".join(rest)}
            if limit is not None:
                args["limit"] = int(limit)
            result = call_tool("search_issues", args, db=db, writes=writes)
        elif command == "get" and len(rest) == 1 and rest[0].isdigit():
            result = call_tool("get_issue", {"id": int(rest[0])}, db=db)
        elif command == "call" and len(rest) == 2:
            result = call_tool(rest[0], json.loads(rest[1]), db=db, writes=writes)
        else:
            sys.stderr.write(USAGE)
            return 2
    except (McpClientError, ValueError) as err:
        sys.stderr.write(f"mcp_client: {err}\n")
        return 2
    print(result.text)
    return 0 if result.ok else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
