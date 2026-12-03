"""build-report: aggregates only, between markers, merged into a file."""
import json
import os
import re
import unittest

try:
    from .helpers import CliTestCase, make_stopped
except ImportError:
    from helpers import CliTestCase, make_stopped

from leverage_log import buildreport
from leverage_log.errors import LeverageError


def costed(record, usd, outcome=None, activity=None):
    record["cost"] = {"tokens_in": None, "tokens_out": None, "usd": usd,
                      "source": "manual", "imported_at": "2026-11-21T00:00:00Z"}
    if outcome:
        record["outcome"] = outcome
    if activity:
        record["activity"] = activity
    return record


def many(count, prefix, **kw):
    return [make_stopped("%s%05x" % (prefix, n), **kw) for n in range(count)]


class AggregateTests(unittest.TestCase):
    def test_only_the_chosen_repo_and_only_stopped_entries_count(self):
        running = make_stopped("c00001")
        running["stopped_at"] = None
        entries = [make_stopped("a00001"), make_stopped("a00002"),
                   make_stopped("b00001", repo="other"), running]
        figures = buildreport.aggregate(entries, "demo")
        self.assertEqual(figures["entries"]["stopped"], 2)
        self.assertEqual(figures["entries"]["running"], 1)
        self.assertEqual(figures["scope"], {"repo": "demo"})

    def test_groups_are_by_tier_and_mode_and_never_combined(self):
        entries = (many(3, "a", tier="low", mode="hand")
                   + many(2, "b", tier="high", mode="delegated")
                   + many(1, "c", tier="low", mode="assisted"))
        groups = buildreport.aggregate(entries, "demo")["tiers_modes"]
        self.assertEqual([(g["tier"], g["mode"], g["n"]) for g in groups],
                         [("low", "hand", 3), ("low", "assisted", 1),
                          ("high", "delegated", 2)])

    def test_activity_rows_count_unannotated_entries_too(self):
        entries = many(2, "a")
        entries[0]["activity"] = "bugfix"
        entries[1]["activity"] = "not-a-real-activity"
        rows = buildreport.aggregate(entries, "demo")["by_activity"]
        self.assertEqual([(r["activity"], r["n"]) for r in rows],
                         [("bugfix", 1), ("unannotated", 1)])
        self.assertEqual(
            buildreport.aggregate(entries, "demo")["entries"]["with_activity"],
            1)

    def test_cost_per_merged_counts_abandoned_spend(self):
        entries = [
            costed(make_stopped("a00001", mode="delegated"), 0.30, "merged"),
            costed(make_stopped("a00002", mode="delegated"), 0.10,
                   "abandoned"),
            costed(make_stopped("a00003", mode="delegated"), 0.20),
            make_stopped("a00004", mode="delegated"),
        ]
        (row,) = buildreport.aggregate(entries, "demo")["cost_per_merged"]
        self.assertEqual(row["mode"], "delegated")
        self.assertEqual(
            (row["n_costed"], row["merged"], row["abandoned"],
             row["no_outcome"]), (3, 1, 1, 1))
        self.assertEqual(row["spend_usd"], 0.6)
        self.assertEqual(row["usd_per_merged"], 0.6)

    def test_no_merged_change_gives_no_figure(self):
        entries = [costed(make_stopped("a00001", mode="assisted"), 0.5)]
        (row,) = buildreport.aggregate(entries, "demo")["cost_per_merged"]
        self.assertIsNone(row["usd_per_merged"])

    def test_a_bad_cost_is_ignored(self):
        bad = make_stopped("a00001")
        bad["cost"] = {"usd": "lots"}
        negative = costed(make_stopped("a00002"), -1.0)
        figures = buildreport.aggregate([bad, negative], "demo")
        self.assertEqual(figures["entries"]["with_cost"], 0)
        self.assertEqual(figures["cost_per_merged"], [])

    def test_activity_cost_median_keeps_four_decimals(self):
        entries = [costed(make_stopped("a00001"), 0.0105, activity="bugfix")]
        (row,) = buildreport.aggregate(entries, "demo")["by_activity"]
        self.assertEqual(row["cost"]["median_usd"], 0.0105)

    def test_warning_only_when_some_row_is_small(self):
        big = many(10, "a")
        self.assertIsNone(buildreport.aggregate(big, "demo")["warning"])
        figures = buildreport.aggregate(big[:9], "demo")
        self.assertIn("n < 10", figures["warning"])


class RenderTests(unittest.TestCase):
    def block(self, entries, repo="demo"):
        return buildreport.render(buildreport.aggregate(entries, repo))

    def test_starts_and_ends_with_the_markers(self):
        text = self.block(many(3, "a"))
        self.assertTrue(text.startswith(buildreport.BEGIN + "\n"))
        self.assertTrue(text.endswith(buildreport.END + "\n"))
        self.assertEqual(text.count(buildreport.BEGIN), 1)

    def test_every_small_row_is_marked_and_the_warning_follows(self):
        text = self.block(many(3, "a"))
        rows = [l for l in text.splitlines() if l.startswith("| low |")
                or l.startswith("| bugfix |") or l.startswith("| unannotated")]
        self.assertTrue(rows)
        for row in rows:
            self.assertIn("| n < 10 |", row)
        self.assertIn("n < 10: treat these as anecdotes, not results.", text)

    def test_a_group_of_ten_is_not_marked(self):
        text = self.block(many(10, "a"))
        self.assertNotIn("n < 10", text)

    def test_no_task_text_no_ids_and_no_headline(self):
        entries = many(4, "a")
        entries[0]["task"] = "Rotate the production signing key"
        text = self.block(entries)
        self.assertNotIn("signing key", text)
        for entry in entries:
            self.assertNotIn(entry["id"], text)
        for word in ("overall", "average", "headline", "mean"):
            self.assertNotIn(word, text.lower())
        self.assertIsNone(re.search(r"\d\s?x\b", text))

    def test_figures_are_the_json_figures(self):
        entries = [make_stopped("a%05x" % n, elapsed=e)
                   for n, e in enumerate((10.0, 12.0, 20.0, 40.0))]
        figures = buildreport.aggregate(entries, "demo")
        text = buildreport.render(figures)
        self.assertIn("| low | hand | 4 | 16 (10 to 40) |", text)
        self.assertEqual(figures["tiers_modes"][0]["elapsed_min"]["median"],
                         16.0)

    def test_perception_gap_is_signed(self):
        entries = [make_stopped("a00001", elapsed=40, estimate=20,
                                perceived=2.0)]
        text = self.block(entries)
        self.assertIn("+1.5 (+1.5 to +1.5)", text)

    def test_no_entries_says_so(self):
        text = self.block([])
        self.assertIn("No stopped entries yet.", text)
        self.assertNotIn("| Tier |", text)

    def test_no_cost_says_so(self):
        self.assertIn("No entry carries a cost yet.", self.block(many(2, "a")))

    def test_number_formats(self):
        self.assertEqual(buildreport.num(4.0), "4")
        self.assertEqual(buildreport.num(100.0), "100")
        self.assertEqual(buildreport.num(0.67), "0.67")
        self.assertEqual(buildreport.signed(0.0), "+0")
        self.assertEqual(buildreport.signed(-0.17), "-0.17")
        self.assertEqual(buildreport.money(3.5), "3.50")
        self.assertEqual(buildreport.money(0.0105), "0.0105")
        self.assertEqual(buildreport.money(0.0), "0.00")


class MergeTests(unittest.TestCase):
    B = buildreport.BEGIN + "\nnew\n" + buildreport.END + "\n"

    def test_a_new_file_is_just_the_block(self):
        self.assertEqual(buildreport.merge_block(None, self.B), self.B)
        self.assertEqual(buildreport.merge_block("  \n", self.B), self.B)

    def test_a_file_without_markers_gets_the_block_at_the_end(self):
        out = buildreport.merge_block("# Report\n\ntext\n", self.B)
        self.assertEqual(out, "# Report\n\ntext\n\n" + self.B)

    def test_the_marked_block_is_replaced_and_the_rest_kept(self):
        old = "intro\n" + buildreport.BEGIN + "\nold\n" + buildreport.END \
            + "\nafter\n"
        out = buildreport.merge_block(old, self.B)
        self.assertEqual(out, "intro\n" + self.B + "after\n")
        self.assertEqual(buildreport.merge_block(out, self.B), out)

    def test_crlf_files_stay_crlf(self):
        old = "intro\r\n" + buildreport.BEGIN + "\r\nold\r\n" \
            + buildreport.END + "\r\nafter\r\n"
        out = buildreport.merge_block(old, self.B)
        self.assertNotIn("\n", out.replace("\r\n", ""))

    def test_damaged_markers_are_refused(self):
        for text in (buildreport.BEGIN + "\nno end\n",
                     buildreport.END + "\n" + buildreport.BEGIN + "\n",
                     self.B + self.B):
            with self.assertRaises(LeverageError):
                buildreport.merge_block(text, self.B)


class BuildReportCommandTests(CliTestCase):
    detected_repo = "demo"

    @staticmethod
    def read_bytes(path):
        with open(path, "rb") as handle:
            return handle.read()

    def seed(self, count=3):
        self.write_records(many(count, "a"))

    def test_prints_the_block_by_default(self):
        self.seed()
        code, out, _ = self.run_cli("build-report")
        self.assertEqual(code, 0)
        self.assertTrue(out.startswith(buildreport.BEGIN))
        self.assertIn("Repo: demo", out)

    def test_json_is_the_figures_the_block_is_made_from(self):
        self.seed()
        code, out, _ = self.run_cli("build-report", "--json")
        self.assertEqual(code, 0)
        figures = json.loads(out)
        self.assertEqual(figures["entries"]["stopped"], 3)
        self.assertEqual(figures["scope"]["repo"], "demo")
        code, text, _ = self.run_cli("build-report")
        self.assertEqual(text, buildreport.render(figures))

    def test_repo_flag_overrides_detection(self):
        self.write_records(many(2, "a", repo="other"))
        code, out, _ = self.run_cli("build-report", "--repo", "other",
                                    "--json")
        self.assertEqual(json.loads(out)["entries"]["stopped"], 2)

    def test_outside_a_repo_without_repo_is_a_usage_error(self):
        self.detected_repo = None
        code, _, err = self.run_cli("build-report")
        self.assertEqual(code, 2)
        self.assertIn("--repo", err)

    def test_out_creates_then_replaces_and_keeps_the_rest(self):
        self.seed(3)
        path = os.path.join(self.dir, "docs", "report.md")
        code, out, _ = self.run_cli("build-report", "--out", path)
        self.assertEqual(code, 0, out)
        self.assertIn("3 stopped entries", out)
        with open(path, encoding="utf-8") as handle:
            first = handle.read()
        with open(path, "w", encoding="utf-8", newline="") as handle:
            handle.write("# Heading\n\n" + first + "\nA closing note.\n")
        self.write_records(many(2, "d", tier="high", mode="delegated"))
        code, _, _ = self.run_cli("build-report", "--out", path)
        self.assertEqual(code, 0)
        with open(path, encoding="utf-8") as handle:
            text = handle.read()
        self.assertTrue(text.startswith("# Heading\n"))
        self.assertTrue(text.rstrip().endswith("A closing note."))
        self.assertIn("| high | delegated | 2 |", text)
        self.assertEqual(text.count(buildreport.BEGIN), 1)
        self.assertFalse(os.path.exists(path + ".tmp"))

    def test_out_refuses_a_file_with_broken_markers(self):
        self.seed()
        path = os.path.join(self.dir, "r.md")
        with open(path, "w", encoding="utf-8") as handle:
            handle.write(buildreport.BEGIN + "\nno end\n")
        before = self.read_bytes(path)
        code, _, err = self.run_cli("build-report", "--out", path)
        self.assertEqual(code, 1)
        self.assertIn("markers", err)
        self.assertEqual(self.read_bytes(path), before)

    def test_json_and_out_cannot_be_combined(self):
        self.seed()
        code, _, err = self.run_cli("build-report", "--json", "--out", "x.md")
        self.assertEqual(code, 2)
        self.assertIn("--out", err)

    def test_the_log_is_not_changed(self):
        self.seed()
        before = self.raw_log()
        self.run_cli("build-report")
        self.assertEqual(self.raw_log(), before)


if __name__ == "__main__":
    unittest.main()
