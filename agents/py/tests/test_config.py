import unittest

from shoal_agents.config import repo_root, resolve_model
from shoal_agents.issues import IssueNotFound, load_issue
from shoal_agents.jsonschema_lite import validate
from shoal_agents.schemas import ANSWER_SCHEMA, RESULT_SCHEMA


class ModelTests(unittest.TestCase):
    def test_shoal_model_comes_first(self):
        self.assertEqual(
            resolve_model(repo_root(), {"SHOAL_MODEL": "some-model"}), "some-model"
        )

    def test_then_config_models_json(self):
        self.assertTrue(resolve_model(repo_root(), {}).startswith("claude-"))


class IssueTests(unittest.TestCase):
    def test_issue_n_is_the_nth_fixture_issue(self):
        issue = load_issue(repo_root(), 12)
        self.assertEqual(issue["title"], "Sort the web list by due date")
        self.assertTrue(issue["comments"])

    def test_rejects_an_id_outside_the_fixtures(self):
        for bad in (0, 9999):
            with self.assertRaises(IssueNotFound):
                load_issue(repo_root(), bad)


class SchemaTests(unittest.TestCase):
    def test_loads_both(self):
        self.assertIs(ANSWER_SCHEMA["additionalProperties"], False)
        self.assertIn("status", RESULT_SCHEMA["required"])

    def test_the_checker_finds_what_is_wrong(self):
        answer = {
            "summary": "s",
            "likely_files": [{"path": "a.ts", "reason": "r"}],
            "reproduction_steps": ["x"],
            "confidence": "high",
        }
        self.assertEqual(validate(answer, ANSWER_SCHEMA), [])
        self.assertTrue(validate({**answer, "confidence": "sure"}, ANSWER_SCHEMA))
        self.assertTrue(validate({**answer, "extra": 1}, ANSWER_SCHEMA))
        self.assertTrue(validate({"summary": "s"}, ANSWER_SCHEMA))


if __name__ == "__main__":
    unittest.main()
