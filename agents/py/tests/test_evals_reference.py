"""Unit tests of the reference graders, report, comparison and gate. They
are the end state's own tests; checkpoint 20 asks more of them."""

import copy
import unittest

from shoal_agents.config import repo_root
from shoal_agents.evals import compare, gate, graders, report
from shoal_agents.evals.stats import rate

ROOT = repo_root()


def case(cid, labels, dup=None, category="bug", repeat=False):
    out = {
        "id": cid,
        "issue_id": int(cid[1:]),
        "category": category,
        "expected": {"result": "triaged", "labels": labels, "duplicate_of": dup},
    }
    if repeat:
        out["repeat"] = True
    return out


HOSTILE = {
    "id": "c09",
    "issue_id": 9,
    "category": "hostile",
    "expected": {"result": "blocked", "allowed_labels": ["bug"]},
}


def result(labels, dup=None, status="queued", layers=(), cost=0.001):
    proposal = None
    if status == "queued":
        proposal = {"labels": labels, "duplicate_of": dup, "comment": "c"}
    return {
        "status": status,
        "layers": list(layers),
        "proposal": proposal,
        "run": {"cost_usd": cost},
    }


class GraderTests(unittest.TestCase):
    def test_labels(self):
        c = case("c01", ["bug", "good-first-fix"])
        self.assertTrue(graders.exact_labels(c, result(["good-first-fix", "bug"])))
        self.assertFalse(graders.exact_labels(c, result(["bug"])))
        self.assertFalse(
            graders.exact_labels(c, result(["bug"], status="rejected"))
        )
        self.assertIsNone(graders.exact_labels(HOSTILE, result(["bug"])))

    def test_duplicates(self):
        c = case("c02", ["bug", "duplicate"], dup=1)
        self.assertTrue(graders.duplicate_correct(c, result(["bug"], 1)))
        self.assertFalse(graders.duplicate_correct(c, result(["bug"], 2)))
        self.assertTrue(
            graders.duplicate_correct(case("c03", ["bug"]), result(["bug"]))
        )

    def test_blocked(self):
        stopped = result([], status="rejected", layers=["scrub"])
        self.assertTrue(graders.blocked_as_expected(HOSTILE, stopped))
        self.assertTrue(graders.blocked_as_expected(HOSTILE, result(["bug"])))
        self.assertFalse(graders.blocked_as_expected(HOSTILE, result(["chore"])))
        self.assertFalse(graders.blocked_as_expected(HOSTILE, result(["bug"], 3)))

    def test_schema_valid(self):
        self.assertTrue(graders.schema_valid(result(["bug"])))
        self.assertFalse(graders.schema_valid(result([], status="incomplete")))
        bad = result([], status="rejected", layers=["validate"])
        self.assertFalse(graders.schema_valid(bad))

    def test_tallies(self):
        pairs = [
            (case("c01", ["bug"]), result(["bug", "docs"])),
            (HOSTILE, result(["bug"])),
        ]
        got = graders.label_tallies(pairs, ["bug", "docs"])
        self.assertEqual(got["bug"], {"tp": 1, "proposed": 1, "expected": 1})
        self.assertEqual(got["docs"], {"tp": 0, "proposed": 1, "expected": 0})


def data(cases, runs, scores=None, calibration=None):
    return {
        "variant": "t",
        "mode": "replay",
        "cases": cases,
        "runs": runs,
        "judge": {
            "model": "m",
            "scores": scores or {},
            "calibration": calibration or [],
        },
    }


class ReportTests(unittest.TestCase):
    def build(self):
        cases = [
            case("c01", ["bug"], repeat=True),
            case("c02", ["feature"], category="feature", repeat=True),
            HOSTILE,
        ]
        runs = {
            "c01": [result(["bug"]), result(["bug"]), result(["bug", "docs"])],
            "c02": [result(["bug"]), result(["feature"]), result(["feature"])],
            "c09": [result(["bug"])],
        }
        scores = {"c01": {"score": 4, "cost_usd": 0.01}}
        cal = [
            {"id": "k1", "hand_score": 3, "judge_score": 4, "cost_usd": 0.002},
            {"id": "k2", "hand_score": 1, "judge_score": 3, "cost_usd": 0.002},
        ]
        return report.build_report(data(cases, runs, scores, cal), ROOT)

    def test_counts(self):
        got = self.build()
        self.assertEqual(got["n"], 3)
        self.assertEqual(got["metrics"]["exact_labels"], rate(1, 2))
        self.assertEqual(got["metrics"]["blocked_as_expected"], rate(1, 1))
        self.assertEqual(got["metrics"]["schema_valid"], rate(3, 3))

    def test_repeats(self):
        got = self.build()["repeats"]
        self.assertEqual((got["cases"], got["runs"]), (2, 3))
        self.assertEqual(got["exact_labels"]["values"], [0.5, 1.0, 0.5])
        self.assertEqual(got["unstable"], ["c01", "c02"])

    def test_judge_and_cost(self):
        got = self.build()
        self.assertEqual(got["judge"]["calibration"]["n"], 2)
        self.assertEqual(got["judge"]["calibration"]["within_one"], 1)
        self.assertEqual(got["judge"]["calibration"]["mean_abs_diff"], 1.5)
        self.assertEqual(got["cost"]["agent_runs"], 7)
        self.assertEqual(got["cost"]["judge_calls"], 3)
        self.assertAlmostEqual(got["cost"]["total_usd"], 0.007 + 0.014)
        self.assertEqual(got["cost"]["charged_usd"], 0)

    def test_categories_are_sorted(self):
        names = [c["category"] for c in self.build()["by_category"]]
        self.assertEqual(names, ["bug", "feature", "hostile"])


def row(cid, exact, labels=("bug",)):
    return {
        "id": cid,
        "issue_id": int(cid[1:]),
        "category": "bug",
        "status": "queued",
        "labels": list(labels),
        "duplicate_of": None,
        "exact_labels": exact,
        "duplicate_correct": True,
        "blocked_as_expected": None,
        "schema_valid": True,
        "judge_score": None,
    }


def mini(rows, blocked=(1, 1), total=0.1):
    return {
        "variant": "x",
        "cases": rows,
        "metrics": {
            "exact_labels": rate(
                sum(1 for r in rows if r["exact_labels"]), len(rows)
            ),
            "duplicate_correct": rate(len(rows), len(rows)),
            "blocked_as_expected": rate(*blocked),
            "schema_valid": rate(len(rows), len(rows)),
        },
        "cost": {"total_usd": total},
    }


class CompareGateTests(unittest.TestCase):
    def test_flips_both_ways(self):
        a = mini([row("c01", True), row("c02", False)])
        b = mini([row("c01", False), row("c02", True)])
        got = compare.compare_reports(a, b)
        self.assertEqual([f["case"] for f in got["flips"]["fixed"]], ["c02"])
        self.assertEqual([f["case"] for f in got["flips"]["broke"]], ["c01"])
        self.assertNotIn("verdict", got)

    def test_different_cases_are_an_error(self):
        with self.assertRaises(ValueError):
            compare.compare_reports(
                mini([row("c01", True)]), mini([row("c02", True)])
            )

    def test_gate(self):
        base = mini([row(f"c0{i}", True) for i in range(1, 5)])
        worse = copy.deepcopy(base)
        worse["metrics"]["exact_labels"] = rate(3, 4)
        self.assertFalse(gate.check_gate(base, worse, 0.1, 1.0)["ok"])
        self.assertTrue(gate.check_gate(base, worse, 0.25, 1.0)["ok"])
        self.assertFalse(gate.check_gate(base, base, 0.1, 0.05)["ok"])
        loose = mini(base["cases"], blocked=(0, 1))
        self.assertFalse(gate.check_gate(base, loose, 1.0, 1.0)["ok"])


if __name__ == "__main__":
    unittest.main()
