import unittest

from shoal_agents.config import MAX_BUDGET_USD, MAX_TURNS
from shoal_agents.options import build_options

OPTIONS = build_options("a-model", "/repo")
WRITE = ("Bash", "Edit", "Write", "NotebookEdit", "WebFetch", "WebSearch")


class OptionsTests(unittest.TestCase):
    def test_only_the_read_and_search_tools(self):
        self.assertEqual(sorted(OPTIONS["tools"]), ["Glob", "Grep", "Read"])
        self.assertEqual(sorted(OPTIONS["allowed_tools"]), ["Glob", "Grep", "Read"])
        for tool in WRITE:
            self.assertNotIn(tool, OPTIONS["tools"])
            self.assertNotIn(tool, OPTIONS["allowed_tools"])
            self.assertIn(tool, OPTIONS["disallowed_tools"])

    def test_asks_nothing_and_bypasses_nothing(self):
        self.assertEqual(OPTIONS["permission_mode"], "dontAsk")
        self.assertNotIn("allow_dangerously_skip_permissions", OPTIONS)

    def test_loads_no_settings(self):
        self.assertEqual(OPTIONS["setting_sources"], [])

    def test_restates_the_deny_rules_for_the_secret_files(self):
        rules = " ".join(OPTIONS["disallowed_tools"])
        self.assertIn("Read(./.env)", rules)
        self.assertIn("secrets.local.json", rules)

    def test_caps_turns_and_cost(self):
        self.assertEqual(OPTIONS["max_turns"], MAX_TURNS)
        self.assertEqual(OPTIONS["max_budget_usd"], MAX_BUDGET_USD)
        small = build_options("m", "/repo", 2, 0.01)
        self.assertEqual(small["max_turns"], 2)
        self.assertEqual(small["max_budget_usd"], 0.01)

    def test_the_model_is_the_argument(self):
        self.assertEqual(OPTIONS["model"], "a-model")

    def test_asks_for_the_structured_answer(self):
        self.assertEqual(OPTIONS["output_format"]["type"], "json_schema")
        self.assertIn(
            "likely_files", OPTIONS["output_format"]["schema"]["required"]
        )


if __name__ == "__main__":
    unittest.main()
