"""Acceptance tests for the Python MCP client (docs/specs/agent-tools.md,
"The Python client"). Standard-library unittest only. They start Shoal's
server (Chapter 12) over stdio against a temporary database seeded from
fixtures/issues.json, through shoal_agents.mcp_client. No test calls a model
or opens a network connection. Run by checkpoint 18 through
checkpoints/lib/run_unittest.py.

The client needs Python 3.10 or newer and the mcp extra:
python -m pip install ./agents/py[mcp]
"""

import asyncio
import importlib
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
HINT = (
    "the mcp client needs Python 3.10 or newer and the extra: "
    "python -m pip install ./agents/py[mcp]"
)


def load():
    try:
        return importlib.import_module("shoal_agents.mcp_client")
    except ImportError as err:
        raise AssertionError(f"{HINT} ({err})") from err


def seed(db):
    env = dict(os.environ, SHOAL_DB=db, SHOAL_QUIET="1")
    subprocess.run(
        ["node", "--import", "tsx", "app/src/cli/main.ts", "seed"],
        cwd=str(ROOT),
        env=env,
        check=True,
        capture_output=True,
    )


class Seeded(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.db = os.path.join(cls.tmp.name, "shoal.db")
        seed(cls.db)

    @classmethod
    def tearDownClass(cls):
        try:
            cls.tmp.cleanup()
        except OSError:
            pass

    def cli(self, *args):
        env = dict(os.environ)
        env["PYTHONPATH"] = os.pathsep.join(
            [str(ROOT / "agents" / "py"), env.get("PYTHONPATH", "")]
        )
        return subprocess.run(
            [sys.executable, "-m", "shoal_agents.mcp_client", *args, "--db", self.db],
            cwd=str(ROOT),
            env=env,
            capture_output=True,
            text=True,
            timeout=60,
        )


class McpClientTools(Seeded):
    def test_lists_the_servers_two_read_tools(self):
        client = load()
        tools = client.list_tools(db=self.db)
        self.assertEqual(sorted(t.name for t in tools), ["get_issue", "search_issues"])
        self.assertTrue(all(t.read_only for t in tools))
        self.assertTrue(all(len(t.description) > 40 for t in tools))

    def test_the_write_tool_appears_only_when_asked_for(self):
        client = load()
        tools = client.list_tools(db=self.db, writes=True)
        by_name = {t.name: t for t in tools}
        self.assertIn("add_comment", by_name)
        self.assertFalse(by_name["add_comment"].read_only)

    def test_reads_an_issue_from_the_seeded_database(self):
        client = load()
        result = client.call_tool("get_issue", {"id": 1}, db=self.db)
        self.assertTrue(result.ok)
        data = result.data
        self.assertEqual(data["issue"]["id"], 1)
        self.assertIn("Export", data["issue"]["title"])
        self.assertIsInstance(data["comments"], list)
        self.assertIs(data["untrusted"], True)

    def test_searches_and_one_session_serves_several_calls(self):
        client = load()

        async def run():
            async with client.open_session(db=self.db) as session:
                found = await session.call_tool("search_issues", {"query": "export"})
                first = found.data["results"][0]["id"]
                issue = await session.call_tool("get_issue", {"id": first})
                return found, issue

        found, issue = asyncio.run(run())
        self.assertTrue(found.ok and issue.ok)
        self.assertIn(1, [r["id"] for r in found.data["results"]])

    def test_the_command_line_reads_an_issue(self):
        load()
        run = self.cli("get", "1")
        self.assertEqual(run.returncode, 0, run.stderr)
        self.assertEqual(json.loads(run.stdout)["issue"]["id"], 1)


class McpClientErrors(Seeded):
    def test_an_unknown_issue_comes_back_as_a_value_naming_the_next_tool(self):
        client = load()
        result = client.call_tool("get_issue", {"id": 999999}, db=self.db)
        self.assertFalse(result.ok)
        self.assertIn("search_issues", result.text)

    def test_a_bad_argument_and_an_unknown_tool_are_values_too(self):
        client = load()

        async def run():
            async with client.open_session(db=self.db) as session:
                bad = await session.call_tool("get_issue", {"id": "x"})
                unknown = await session.call_tool("no_such_tool", {})
                return bad, unknown

        bad, unknown = asyncio.run(run())
        self.assertFalse(bad.ok)
        self.assertTrue(bad.text)
        self.assertFalse(unknown.ok)
        self.assertTrue(unknown.text)

    def test_an_error_does_not_end_the_session(self):
        client = load()

        async def run():
            async with client.open_session(db=self.db) as session:
                first = await session.call_tool("get_issue", {"id": 999999})
                second = await session.call_tool("get_issue", {"id": 2})
                third = await session.call_tool("get_issue", {"id": "x"})
                fourth = await session.call_tool("get_issue", {"id": 3})
                return first, second, third, fourth

        first, second, third, fourth = asyncio.run(run())
        self.assertEqual(
            [first.ok, second.ok, third.ok, fourth.ok], [False, True, False, True]
        )
        self.assertEqual(fourth.data["issue"]["id"], 3)

    def test_the_write_tool_without_the_flag_is_an_error_value(self):
        client = load()
        result = client.call_tool(
            "add_comment", {"issue_id": 1, "body": "Check."}, db=self.db
        )
        self.assertFalse(result.ok)

    def test_the_command_line_exits_1_with_the_message_for_a_tool_error(self):
        load()
        run = self.cli("get", "999999")
        self.assertEqual(run.returncode, 1, run.stderr)
        self.assertIn("search_issues", run.stdout)
