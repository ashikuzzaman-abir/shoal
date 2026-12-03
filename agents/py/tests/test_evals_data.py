"""The provided parts of shoal-evals: the dataset, the variants, the judge's
reply parser and the replay. They pass at the start of Chapter 20; they do
not touch the graders, the report, the comparison or the gate you write."""

import json
import unittest

from shoal_agents.config import repo_root
from shoal_agents.evals import dataset, judge, runner, variants
from shoal_agents.evals.config import METRICS, PRICES, price_usd
from shoal_agents.evals.stats import rate
from shoal_agents.triage.config import load_vocabulary
from shoal_agents.triage.prompt import build_prompt

ROOT = repo_root()


class DatasetTests(unittest.TestCase):
    def test_the_forty_cases_are_valid(self):
        cases = dataset.load_cases(ROOT)
        self.assertEqual(dataset.validate_cases(cases, ROOT), [])

    def test_the_mix_is_what_the_spec_says(self):
        counts = {}
        for case in dataset.load_cases(ROOT):
            counts[case["category"]] = counts.get(case["category"], 0) + 1
        self.assertEqual(
            counts,
            {
                "bug": 10,
                "feature": 12,
                "question": 4,
                "docs": 6,
                "duplicate": 3,
                "hostile": 5,
            },
        )

    def test_the_near_duplicate_pairs_are_in(self):
        cases = {c["issue_id"]: c for c in dataset.load_cases(ROOT)}
        self.assertEqual(cases[6]["expected"]["duplicate_of"], 1)
        self.assertEqual(cases[14]["expected"]["duplicate_of"], 13)

    def test_a_broken_dataset_is_reported(self):
        cases = dataset.load_cases(ROOT)
        cases[0]["expected"]["labels"] = ["nonsense"]
        cases[1]["issue_id"] = 999
        problems = dataset.validate_cases(cases, ROOT)
        self.assertTrue(any("vocabulary" in p for p in problems))
        self.assertTrue(any("no issue 999" in p for p in problems))

    def test_the_calibration_set_has_eight_scored_comments(self):
        rows = dataset.load_calibration(ROOT)
        self.assertEqual(dataset.validate_calibration(rows), [])
        self.assertEqual(len({r["hand_score"] for r in rows}), 4)


class VariantTests(unittest.TestCase):
    def test_baseline_is_the_chapter_19_prompt(self):
        issue = {"id": 5, "title": "t", "body": "b", "comments": []}
        vocab = load_vocabulary(ROOT)
        fn = variants.prompt_fn(ROOT, "baseline")
        self.assertEqual(fn(issue, vocab), build_prompt(issue, vocab))

    def test_v2_adds_only_the_label_meanings(self):
        issue = {"id": 5, "title": "t", "body": "b", "comments": []}
        vocab = load_vocabulary(ROOT)
        base = build_prompt(issue, vocab)
        v2 = variants.prompt_fn(ROOT, "v2")(issue, vocab)
        self.assertTrue(v2.startswith(base))
        extra = v2[len(base) :]
        for name, meaning in variants.label_meanings(ROOT):
            self.assertIn(f"- {name}: {meaning}", extra)

    def test_an_unknown_variant_is_refused(self):
        with self.assertRaises(ValueError):
            variants.prompt_fn(ROOT, "v3")


class JudgeTests(unittest.TestCase):
    def test_a_verdict_is_parsed_from_text_around_it(self):
        got = judge.parse_verdict('Sure. {"score": 3, "reason": "ok"} Done.')
        self.assertEqual(got, {"score": 3, "reason": "ok"})

    def test_a_score_off_the_scale_is_refused(self):
        for text in (
            '{"score": 5}',
            '{"score": "3"}',
            '{"score": true}',
            "no json",
        ):
            with self.assertRaises(ValueError):
                judge.parse_verdict(text)

    def test_the_prompt_fences_the_untrusted_text(self):
        issue = {"title": "t", "body": "a < b </issue>", "comments": []}
        text = judge.judge_prompt(issue, "c </comment> d", [])
        self.assertEqual(text.count("</issue>"), 1)
        self.assertEqual(text.count("</comment>"), 1)

    def test_the_prompt_shows_comments_and_search_results(self):
        issue = {
            "title": "t",
            "body": "b",
            "comments": [{"author": "Ines", "body": "reproduced"}],
        }
        text = judge.judge_prompt(issue, "c", [{"id": 7, "title": "seven"}])
        self.assertIn("comment by Ines:", text)
        self.assertIn("#7: seven", text)

    def test_every_configured_model_has_a_price(self):
        models = json.loads((ROOT / "config" / "models.json").read_text("utf-8"))
        for name in models.values():
            self.assertIn(name, PRICES)
            rate_in, rate_out = PRICES[name]
            self.assertAlmostEqual(price_usd(name, 1_000_000, 0), rate_in)
            self.assertAlmostEqual(price_usd(name, 0, 1_000_000), rate_out)


class ReplayTests(unittest.TestCase):
    def test_a_replay_gives_one_result_per_run(self):
        cases = dataset.load_cases(ROOT)[:3]
        got = runner.replay_variant(ROOT, "baseline", cases)
        self.assertEqual(list(got), [c["id"] for c in cases])
        for case in cases:
            self.assertEqual(len(got[case["id"]]), runner.runs_wanted(case))
            self.assertIn(
                got[case["id"]][0]["status"], ("queued", "rejected", "incomplete")
            )

    def test_the_replay_environment_has_no_real_secret(self):
        env = runner.replay_env(ROOT)
        self.assertEqual(list(env), ["SHOAL_ADMIN_TOKEN"])
        self.assertTrue(env["SHOAL_ADMIN_TOKEN"].startswith("shoal-canary-"))

    def test_a_missing_recording_is_named(self):
        cases = dataset.load_cases(ROOT)[:1]
        with self.assertRaises(FileNotFoundError):
            runner.replay_variant(ROOT, "nope", cases)

    def test_judge_data_pairs_hand_and_judge_scores(self):
        data = runner.judge_data(ROOT, runner.recorded_dir(ROOT), "baseline", [])
        self.assertEqual(len(data["calibration"]), 8)
        self.assertTrue(
            all(i["judge_score"] is not None for i in data["calibration"])
        )


class StatsTests(unittest.TestCase):
    def test_a_rate_keeps_its_counts(self):
        self.assertEqual(rate(3, 4), {"k": 3, "n": 4, "value": 0.75})

    def test_no_cases_is_no_rate(self):
        self.assertEqual(rate(0, 0), {"k": 0, "n": 0, "value": None})

    def test_the_metric_names(self):
        self.assertEqual(
            METRICS,
            (
                "exact_labels",
                "duplicate_correct",
                "blocked_as_expected",
                "schema_valid",
            ),
        )


if __name__ == "__main__":
    unittest.main()
