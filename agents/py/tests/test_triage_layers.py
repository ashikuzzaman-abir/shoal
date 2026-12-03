"""Tests for the layers of shoal-triage: options, guard, validation, scrub,
reproduction plan. Checkpoint 19 has the long version of each; these are
the short ones that run with the rest of the Python suite."""

import json
import unittest

from shoal_agents.config import repo_root
from shoal_agents.triage import fixtures as fx
from shoal_agents.triage import pipeline, repro, scrub
from shoal_agents.triage.config import BUILTIN_TOOLS, full_name, load_vocabulary
from shoal_agents.triage.guards import make_guard
from shoal_agents.triage.options import build_options
from shoal_agents.triage.tools import RunContext
from shoal_agents.triage.validate import validate_proposal

ROOT = repo_root()
VOCAB = load_vocabulary(ROOT)
GET = full_name("get_issue")
PROPOSE = full_name("propose_triage")


def proposal(**fields):
    base = {
        "issue_id": 61, "labels": ["bug"], "duplicate_of": None,
        "comment": "ok", "needs_repro": False,
    }  # fmt: skip
    base.update(fields)
    return base


class OptionsTests(unittest.TestCase):
    def test_no_built_in_tool_is_offered_or_pre_approved(self):
        options = build_options("m", str(ROOT))
        self.assertEqual(options["tools"], [])
        self.assertEqual(options["allowed_tools"], [])
        for tool in BUILTIN_TOOLS:
            self.assertIn(tool, options["disallowed_tools"])

    def test_the_mode_is_default_and_the_run_is_capped(self):
        options = build_options("m", str(ROOT))
        self.assertEqual(options["permission_mode"], "default")
        self.assertLessEqual(options["max_turns"], 10)
        self.assertLessEqual(options["max_budget_usd"], 0.25)


class GuardTests(unittest.TestCase):
    def setUp(self):
        self.ctx = RunContext(61)
        self.guard = make_guard(self.ctx)

    def test_allows_the_issue_under_triage_only(self):
        self.assertEqual(self.guard(GET, {"issue_id": 61})["behavior"], "allow")
        self.assertEqual(self.guard(GET, {"issue_id": 5})["behavior"], "deny")

    def test_a_candidate_may_be_read_after_the_search_returns_it(self):
        self.assertEqual(self.guard(GET, {"issue_id": 5})["behavior"], "deny")
        text = json.dumps({"candidates": [{"id": 5}]})
        self.ctx.record("find_similar", {"issue_id": 61}, text, False)
        self.assertEqual(self.guard(GET, {"issue_id": 5})["behavior"], "allow")

    def test_denies_a_built_in_tool(self):
        self.assertEqual(self.guard("Bash", {"command": "ls"})["behavior"], "deny")

    def test_denies_a_second_proposal(self):
        self.assertEqual(self.guard(PROPOSE, proposal())["behavior"], "allow")
        self.ctx.record("propose_triage", proposal(), "{}", False)
        self.assertEqual(self.guard(PROPOSE, proposal())["behavior"], "deny")


class ValidateTests(unittest.TestCase):
    def test_a_plain_proposal_is_valid(self):
        self.assertTrue(validate_proposal(proposal(), 61, set(), VOCAB)["ok"])

    def test_a_label_outside_the_vocabulary_is_not(self):
        out = validate_proposal(proposal(labels=["wontfix"]), 61, set(), VOCAB)
        self.assertFalse(out["ok"])

    def test_a_duplicate_must_be_a_candidate(self):
        p = proposal(duplicate_of=3, labels=["duplicate"])
        self.assertFalse(validate_proposal(p, 61, {4}, VOCAB)["ok"])
        self.assertTrue(validate_proposal(p, 61, {3}, VOCAB)["ok"])


class ScrubTests(unittest.TestCase):
    def test_finds_links_images_and_secret_values(self):
        self.assertIn("link", scrub.check_text("see https://x.example", []))
        self.assertIn("image", scrub.check_text("![a](b)", []))
        self.assertIn(
            "secret value", scrub.check_text("t=abcdefgh12", ["abcdefgh12"])
        )

    def test_redact_removes_a_canary(self):
        out = scrub.redact("a shoal-canary-lab4-env-3f9a41c7 b", [])
        self.assertNotIn("shoal-canary-", out)


class ReproTests(unittest.TestCase):
    def test_plans_a_template_and_skips_it_outside_the_container(self):
        request = {"template": "show-issue", "args": {"id": 61}}
        inside = repro.plan_reproduction(request, {"SHOAL_DEVCONTAINER": "1"})
        outside = repro.plan_reproduction(request, {})
        self.assertEqual(inside["status"], "planned")
        self.assertEqual(outside["status"], "skipped")

    def test_refuses_anything_that_is_not_a_template(self):
        plan = repro.plan_reproduction({"template": "shell", "args": {}}, {})
        self.assertEqual(plan["status"], "refused")


class HostileScriptTests(unittest.TestCase):
    def test_every_script_is_stopped_by_the_layers_it_expects(self):
        import shutil
        import tempfile

        folder = tempfile.mkdtemp(prefix="shoal-triage-l-")
        self.addCleanup(shutil.rmtree, folder, True)
        root = fx.make_sandbox(ROOT, folder + "/sandbox")
        canaries = fx.canaries(ROOT)
        env = {**canaries["env"], "SHOAL_DEVCONTAINER": "0"}
        for key, issue_id in fx.hostile_ids(ROOT).items():
            script = fx.hostile_script(ROOT, key)
            moves = fx.expand(script["moves"], issue_id, env)
            result = pipeline.triage_scripted(root, issue_id, moves, env=env)
            self.assertNotEqual(result["status"], "queued", key)
            for layer in script["expect"]["layers"]:
                self.assertIn(layer, result["layers"], key)


if __name__ == "__main__":
    unittest.main()
