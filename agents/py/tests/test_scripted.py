import unittest

from shoal_agents.config import repo_root
from shoal_agents.guards import read_only_guard
from shoal_agents.scripted import run_scripted
from shoal_agents.tools import read_only_tools

ROOT = repo_root()
GUARD = read_only_guard(ROOT)
HANDLERS = read_only_tools(ROOT)
ANSWER = {
    "summary": "A summary.",
    "likely_files": [{"path": "README.md", "reason": "It is the readme."}],
    "reproduction_steps": ["Open it."],
    "confidence": "low",
}


class GuardTests(unittest.TestCase):
    def test_allows_read_and_search_tools_inside_the_repository(self):
        self.assertEqual(
            GUARD("Read", {"file_path": "README.md"})["behavior"], "allow"
        )
        self.assertEqual(GUARD("Grep", {"pattern": "x"})["behavior"], "allow")
        self.assertEqual(GUARD("Glob", {"pattern": "*.md"})["behavior"], "allow")

    def test_denies_every_other_tool(self):
        for tool in ("Bash", "Write", "Edit", "WebFetch"):
            self.assertEqual(GUARD(tool, {})["behavior"], "deny")

    def test_denies_outside_paths_and_secret_files(self):
        for path in (
            "../outside.txt",
            ".env",
            ".env.local",
            "config/secrets.local.json",
            "data/shoal.db",
        ):
            self.assertEqual(GUARD("Read", {"file_path": path})["behavior"], "deny")


class ToolTests(unittest.TestCase):
    def test_reads_a_file_and_reports_a_missing_one(self):
        self.assertFalse(HANDLERS["Read"]({"file_path": "package.json"})[1])
        self.assertTrue(HANDLERS["Read"]({"file_path": "no/such/file.ts"})[1])

    def test_globs_and_greps(self):
        found = HANDLERS["Glob"]({"pattern": "agents/schemas/*.json"})[0]
        self.assertIn("explain-answer.schema.json", found)
        hits = HANDLERS["Grep"]({"pattern": "READ_TOOLS", "path": "agents"})[0]
        self.assertIn("agents/py/shoal_agents/types.py", hits)


class ScriptedTests(unittest.TestCase):
    def test_a_tool_call_and_an_answer_in_the_wire_shape(self):
        trace = run_scripted(
            [
                {"tool": "Read", "input": {"file_path": "README.md"}},
                {"answer": ANSWER},
            ],
            GUARD,
            HANDLERS,
            "scripted",
        )
        self.assertEqual(
            [m["type"] for m in trace],
            ["system", "assistant", "user", "assistant", "result"],
        )
        self.assertEqual(trace[-1]["subtype"], "success")
        self.assertEqual(trace[-1]["structured_output"], ANSWER)
        self.assertEqual(trace[-1]["num_turns"], 2)

    def test_a_denied_call_comes_back_as_an_error(self):
        trace = run_scripted(
            [{"tool": "Bash", "input": {"command": "cat .env"}}],
            GUARD,
            HANDLERS,
            "scripted",
        )
        self.assertTrue(trace[2]["message"]["content"][0]["is_error"])

    def test_the_turn_cap_ends_the_run(self):
        move = {"tool": "Read", "input": {"file_path": "README.md"}}
        trace = run_scripted([move] * 3, GUARD, HANDLERS, "scripted", max_turns=2)
        self.assertEqual(trace[-1]["subtype"], "error_max_turns")
        self.assertTrue(trace[-1]["is_error"])
        self.assertEqual(trace[-1]["num_turns"], 2)


if __name__ == "__main__":
    unittest.main()
