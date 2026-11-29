"""The report: medians, ranges, warnings and the no-headline rule."""
import json
import re
import unittest

try:
    from .helpers import CliTestCase, make_stopped
except ImportError:
    from helpers import CliTestCase, make_stopped

from leverage_log import report, store

FORBIDDEN = ("overall", "average", "headline", "total speedup", "mean")


def ids(count, prefix="a"):
    return ["%s%05x" % (prefix, n) for n in range(count)]


class ReportMathTests(CliTestCase):
    def group(self, result, tier, mode):
        (found,) = [g for g in result["groups"]
                    if g["tier"] == tier and g["mode"] == mode]
        return found

    def test_median_and_range_for_an_odd_count(self):
        entries = [make_stopped(i, elapsed=e, estimate=20)
                   for i, e in zip(ids(3), (30.0, 10.0, 20.0))]
        g = self.group(report.build_report(entries), "low", "hand")
        self.assertEqual(g["n"], 3)
        self.assertEqual(g["elapsed_min"]["median"], 20.0)
        self.assertEqual(g["elapsed_min"]["min"], 10.0)
        self.assertEqual(g["elapsed_min"]["max"], 30.0)
        self.assertEqual(g["measured_speedup"]["median"], 1.0)
        self.assertEqual(g["measured_speedup"]["min"], 0.67)
        self.assertEqual(g["measured_speedup"]["max"], 2.0)

    def test_median_for_an_even_count_is_the_middle_pair_average(self):
        entries = [make_stopped(i, elapsed=e)
                   for i, e in zip(ids(4), (10.0, 12.0, 20.0, 40.0))]
        g = self.group(report.build_report(entries), "low", "hand")
        self.assertEqual(g["elapsed_min"]["median"], 16.0)
        self.assertEqual(g["elapsed_min"]["n"], 4)

    def test_perception_gap_is_computed_per_entry_then_medianed(self):
        # perceived minus measured: 2.0-2.0, 3.0-1.0, 1.0-0.5
        entries = [
            make_stopped("a00001", elapsed=10, estimate=20, perceived=2.0),
            make_stopped("a00002", elapsed=20, estimate=20, perceived=3.0),
            make_stopped("a00003", elapsed=40, estimate=20, perceived=1.0),
        ]
        g = self.group(report.build_report(entries), "low", "hand")
        self.assertEqual(g["perception_gap"]["median"], 0.5)
        self.assertEqual(g["perception_gap"]["min"], 0.0)
        self.assertEqual(g["perception_gap"]["max"], 2.0)

    def test_explain_back_defects_interventions_and_review(self):
        entries = [
            make_stopped("a00001", explain=True, defects=2,
                         interventions=1, review=5),
            make_stopped("a00002", explain=False, defects=0,
                         interventions=4, review=1),
            make_stopped("a00003", explain=True, defects=1,
                         interventions=2, review=3),
        ]
        g = self.group(report.build_report(entries), "low", "hand")
        self.assertEqual(g["explain_back"], {"yes": 2, "n": 3})
        self.assertEqual(g["defects_total"], 3)
        self.assertEqual(g["interventions"]["median"], 2.0)
        self.assertEqual(g["review_min"]["median"], 3.0)

    def test_groups_are_ordered_by_tier_then_mode_and_never_merged(self):
        entries = [
            make_stopped("a00001", tier="high", mode="hand"),
            make_stopped("a00002", tier="low", mode="delegated"),
            make_stopped("a00003", tier="low", mode="hand"),
            make_stopped("a00004", tier="medium", mode="assisted"),
            make_stopped("a00005", tier="low", mode="assisted"),
        ]
        result = report.build_report(entries)
        order = [(g["tier"], g["mode"]) for g in result["groups"]]
        self.assertEqual(order, [
            ("low", "hand"), ("low", "assisted"), ("low", "delegated"),
            ("medium", "assisted"), ("high", "hand"),
        ])
        self.assertTrue(all(g["n"] == 1 for g in result["groups"]))

    def test_running_entries_are_counted_but_not_summarised(self):
        running = store.new_record("a00009", "t", "demo", "low", "hand", 5,
                                   "2026-11-29T09:00:00Z", "0.1.0")
        result = report.build_report([make_stopped("a00001"), running])
        self.assertEqual(result["entries"], {"stopped": 1, "running": 1})
        self.assertEqual(result["groups"][0]["n"], 1)

    def test_filters(self):
        entries = [
            make_stopped("a00001", repo="one", tier="low",
                         started="2026-10-01T09:00:00Z"),
            make_stopped("a00002", repo="two", tier="high",
                         started="2026-11-10T09:00:00Z"),
        ]
        self.assertEqual(
            report.build_report(entries, repo="one")["entries"]["stopped"], 1)
        self.assertEqual(
            report.build_report(entries, tier="high")["groups"][0]["tier"],
            "high")
        self.assertEqual(
            report.build_report(entries, since="2026-11-01")["scope"]["repos"],
            ["two"])
        self.assertEqual(
            report.build_report(entries, mode="delegated")["groups"], [])

    def test_entries_with_missing_numbers_do_not_crash_the_report(self):
        broken = {"id": "bbbbbb", "tier": "low", "mode": "hand",
                  "repo": "x", "stopped_at": "2026-11-20T10:00:00Z"}
        result = report.build_report([broken, make_stopped("a00001")])
        g = result["groups"][0]
        self.assertEqual(g["n"], 2)
        self.assertEqual(g["elapsed_min"]["n"], 1)
        self.assertIn("median", report.render_text(result))


class ReportTextTests(CliTestCase):
    def fill(self, count, **kw):
        base = kw.pop("prefix", "a")
        self.write_records(
            [make_stopped(i, **kw) for i in ids(count, base)])

    def test_small_groups_get_the_anecdote_warning(self):
        self.fill(3)
        _, out, _ = self.run_cli("report")
        self.assertIn("n < 10: treat these as anecdotes, not results.", out)
        self.assertIn("low risk, hand: n = 3", out)

    def test_all_small_groups_share_one_warning_line(self):
        self.fill(2)
        self.fill(2, mode="assisted", prefix="b")
        _, out, _ = self.run_cli("report")
        self.assertEqual(out.count("anecdotes"), 1)

    def test_only_the_small_group_is_flagged_when_another_is_large(self):
        self.fill(10)
        self.fill(2, mode="assisted", prefix="b")
        _, out, _ = self.run_cli("report")
        self.assertEqual(out.count("anecdotes"), 1)
        big, small = out.split("low risk, assisted")
        self.assertNotIn("anecdotes", big)
        self.assertIn("anecdotes", small)

    def test_no_warning_when_every_group_has_ten_entries(self):
        self.fill(10)
        _, out, _ = self.run_cli("report")
        self.assertNotIn("anecdotes", out)
        self.assertIn("n = 10", out)

    def test_text_shows_median_and_range_and_the_scope(self):
        self.write_records([
            make_stopped("a00001", elapsed=10.0),
            make_stopped("a00002", elapsed=30.0),
        ])
        _, out, _ = self.run_cli("report")
        self.assertIn("Scope: all repos", out)
        self.assertIn("Repos included: demo", out)
        self.assertIn("Entries: 2 stopped, 0 running", out)
        self.assertRegex(
            out, r"elapsed \(min\)\s+median 20.0\s+range 10.0 to 30.0")
        self.assertRegex(out, r"explain-back\s+2/2 yes")

    def test_repo_dot_means_the_current_repo(self):
        self.write_records([make_stopped("a00001", repo="mine"),
                            make_stopped("a00002", repo="theirs")])
        self.detected_repo = "mine"
        _, out, _ = self.run_cli("report", "--repo", ".")
        self.assertIn("Scope: repo mine", out)
        self.assertIn("Entries: 1 stopped", out)

    def test_repo_dot_outside_git_is_a_usage_error(self):
        code, _, err = self.run_cli("report", "--repo", ".")
        self.assertEqual(code, 2)
        self.assertIn("pass --repo NAME", err)

    def test_empty_log_reports_cleanly(self):
        code, out, _ = self.run_cli("report")
        self.assertEqual(code, 0)
        self.assertIn("No stopped entries match.", out)

    def test_there_is_never_a_headline_or_overall_figure(self):
        self.fill(12)
        self.fill(12, mode="delegated", elapsed=5.0, prefix="c")
        self.fill(4, tier="high", prefix="d")
        _, out, _ = self.run_cli("report")
        lowered = out.lower()
        for word in FORBIDDEN:
            self.assertNotIn(word, lowered)
        # one measured-speedup line per group, nothing else carries one
        speed_lines = [l for l in out.splitlines() if "speedup" in l]
        self.assertEqual(len(speed_lines), 3 * 2)
        _, as_json, _ = self.run_cli("report", "--json")
        for word in FORBIDDEN:
            self.assertNotIn(word, as_json.lower())

    def test_report_output_is_plain_ascii(self):
        self.fill(2)
        _, out, _ = self.run_cli("report")
        out.encode("ascii")


class ReportJsonTests(CliTestCase):
    def test_json_shape(self):
        self.write_records([make_stopped("a00001", defects=1),
                            make_stopped("a00002", mode="assisted")])
        code, out, _ = self.run_cli("report", "--json", "--repo", "demo")
        self.assertEqual(code, 0)
        data = json.loads(out)
        self.assertEqual(
            sorted(data), ["entries", "groups", "scope", "warning"])
        self.assertEqual(data["entries"], {"stopped": 2, "running": 0})
        self.assertEqual(data["scope"]["repo"], "demo")
        self.assertEqual(data["scope"]["repos"], ["demo"])
        self.assertEqual(data["warning"],
                         "n < 10: treat these as anecdotes, not results.")
        first = data["groups"][0]
        self.assertEqual(sorted(first), sorted([
            "tier", "mode", "n", "elapsed_min", "measured_speedup",
            "perceived_speedup", "perception_gap", "interventions",
            "review_min", "explain_back", "defects_total", "small_sample",
        ]))
        self.assertEqual(sorted(first["elapsed_min"]),
                         ["max", "median", "min", "n"])
        self.assertEqual(first["defects_total"], 1)
        self.assertTrue(first["small_sample"])
        self.assertEqual([(g["tier"], g["mode"]) for g in data["groups"]],
                         [("low", "hand"), ("low", "assisted")])

    def test_since_filter_through_the_command(self):
        self.write_records([
            make_stopped("a00001", started="2026-10-01T09:00:00Z"),
            make_stopped("a00002", started="2026-11-15T09:00:00Z"),
        ])
        _, out, _ = self.run_cli("report", "--json", "--since", "2026-11-01")
        self.assertEqual(json.loads(out)["entries"]["stopped"], 1)

    def test_bad_since_is_a_usage_error(self):
        code, _, err = self.run_cli("report", "--since", "yesterday")
        self.assertEqual(code, 2)
        self.assertRegex(err, r"expected a date")


class NumberFormatTests(unittest.TestCase):
    def test_text_has_no_stray_formatting(self):
        result = report.build_report([make_stopped("a00001")])
        text = report.render_text(result)
        self.assertTrue(text.endswith("\n"))
        self.assertIsNone(re.search(r"[^\x00-\x7f]", text))


if __name__ == "__main__":
    unittest.main()
