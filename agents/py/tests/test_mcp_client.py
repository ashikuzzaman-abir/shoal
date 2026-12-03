"""Tests of the MCP client. They start Shoal's server, so they need node,
the repository's npm packages and the mcp extra; without the extra they are
skipped (the offline path of the agents needs no third-party package)."""

import asyncio
import os
import subprocess
import tempfile
import unittest
from pathlib import Path

try:
    from shoal_agents import mcp_client
except ImportError:  # the mcp extra is not installed
    mcp_client = None

ROOT = Path(__file__).resolve().parents[3]


def seed(db):
    env = dict(os.environ, SHOAL_DB=db, SHOAL_QUIET="1")
    subprocess.run(
        ["node", "--import", "tsx", "app/src/cli/main.ts", "seed"],
        cwd=str(ROOT),
        env=env,
        check=True,
        capture_output=True,
    )


@unittest.skipIf(mcp_client is None, "the mcp extra is not installed")
class McpClientTest(unittest.TestCase):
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

    def test_lists_the_two_read_tools(self):
        tools = mcp_client.list_tools(db=self.db)
        self.assertEqual(
            sorted((t.name, t.read_only) for t in tools),
            [("get_issue", True), ("search_issues", True)],
        )

    def test_reads_an_issue(self):
        result = mcp_client.call_tool("get_issue", {"id": 1}, db=self.db)
        self.assertTrue(result.ok)
        self.assertEqual(result.data["issue"]["id"], 1)

    def test_errors_are_values_and_the_session_goes_on(self):
        async def run():
            async with mcp_client.open_session(db=self.db) as s:
                missing = await s.call_tool("get_issue", {"id": 999999})
                bad = await s.call_tool("get_issue", {"id": "x"})
                unknown = await s.call_tool("no_such_tool", {})
                after = await s.call_tool("get_issue", {"id": 2})
                return missing, bad, unknown, after

        missing, bad, unknown, after = asyncio.run(run())
        self.assertFalse(missing.ok)
        self.assertIn("search_issues", missing.text)
        self.assertFalse(bad.ok)
        self.assertFalse(unknown.ok)
        self.assertTrue(after.ok)


if __name__ == "__main__":
    unittest.main()
