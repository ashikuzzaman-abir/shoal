"""start, stop, defect, list, path and the cost stub."""
import json
import os
import unittest

try:
    from .helpers import CliTestCase, FakeStdin
except ImportError:  # discovered with tests/ itself as the start folder
    from helpers import CliTestCase, FakeStdin

KEY_ORDER = [
    "schema", "id", "task", "repo", "tier", "mode", "estimate_min",
    "started_at", "stopped_at", "elapsed_min", "perceived_speedup",
    "measured_speedup", "interventions", "review_min", "verification",
    "explain_without_looking", "defects", "cost", "tool_version",
]


class StartTests(CliTestCase):
    def test_start_writes_a_running_record_in_schema_order(self):
        code, out, _ = self.run_cli(
            "start", "Fix due-date parsing (hand)", "--repo", "shoal",
            "--tier", "low", "--mode", "hand", "--estimate", "20",
            "--at", "2026-11-29T09:00:00Z",
        )
        self.assertEqual(code, 0)
        (record,) = self.read_records()
        self.assertEqual(list(record), KEY_ORDER)
        self.assertEqual(record["schema"], 1)
        self.assertRegex(record["id"], r"^[0-9a-f]{6}$")
        self.assertEqual(record["started_at"], "2026-11-29T09:00:00Z")
        self.assertEqual(record["estimate_min"], 20)
        self.assertIsNone(record["stopped_at"])
        self.assertEqual(record["verification"], [])
        self.assertEqual(record["defects"], [])
        self.assertIsNone(record["cost"])

    def test_start_prints_a_summary_line(self):
        _, out, _ = self.run_cli(
            "start", "Fix due-date parsing (hand)", "--repo", "shoal",
            "--tier", "low", "--mode", "hand", "--estimate", "20",
        )
        self.assertRegex(
            out,
            r"^Started [0-9a-f]{6}: Fix due-date parsing \(hand\) "
            r"\[shoal, low, hand, estimate 20 min\]\n$",
        )

    def test_start_without_flags_and_without_a_terminal_is_a_usage_error(self):
        code, _, err = self.run_cli("start", "Task", "--repo", "demo")
        self.assertEqual(code, 2)
        for flag in ("--tier", "--mode", "--estimate"):
            self.assertIn(flag, err)
        self.assertFalse(os.path.exists(self.log))

    def test_start_without_repo_outside_git_is_a_usage_error(self):
        code, _, err = self.run_cli(
            "start", "Task", "--tier", "low", "--mode", "hand",
            "--estimate", "5",
        )
        self.assertEqual(code, 2)
        self.assertIn("not inside a git repository; pass --repo NAME", err)

    def test_start_uses_the_detected_repo(self):
        self.detected_repo = "found-repo"
        self.run_cli("start", "Task", "--tier", "low", "--mode", "hand",
                     "--estimate", "5")
        self.assertEqual(self.read_records()[0]["repo"], "found-repo")

    def test_second_running_entry_in_the_same_repo_is_refused(self):
        first = self.start("one")
        code, _, err = self.run_cli(
            "start", "two", "--repo", "demo", "--tier", "low",
            "--mode", "hand", "--estimate", "5",
        )
        self.assertEqual(code, 1)
        self.assertIn(first, err)
        self.assertEqual(len(self.read_records()), 1)

    def test_concurrent_flag_and_other_repos_are_allowed(self):
        self.start("one")
        self.start("two", "--concurrent")
        self.start("three", repo="elsewhere")
        self.assertEqual(len(self.read_records()), 3)

    def test_start_asks_for_missing_options_on_a_terminal(self):
        code, out, _ = self.run_cli(
            "start", "Task", "--repo", "demo",
            stdin="medium\nbogus\nassisted\n7.5\n", tty=True,
        )
        self.assertEqual(code, 0)
        (record,) = self.read_records()
        self.assertEqual(record["tier"], "medium")
        self.assertEqual(record["mode"], "assisted")
        self.assertEqual(record["estimate_min"], 7.5)
        self.assertIn("mode must be one of", out)

    def test_estimate_must_be_positive(self):
        code, _, err = self.run_cli(
            "start", "T", "--repo", "d", "--tier", "low", "--mode",
            "hand", "--estimate", "0",
        )
        self.assertEqual(code, 2)
        self.assertIn("above zero", err)


class StopTests(CliTestCase):
    def test_stop_records_every_answer_and_the_measured_speedup(self):
        entry = self.start(at="2026-11-29T09:00:00Z")
        code, out, _ = self.run_cli(
            "stop", entry, "--at", "2026-11-29T09:18:30Z",
            *self.stop_args(),
        )
        self.assertEqual(code, 0)
        (record,) = self.read_records()
        self.assertEqual(record["stopped_at"], "2026-11-29T09:18:30Z")
        self.assertEqual(record["elapsed_min"], 18.5)
        self.assertEqual(record["measured_speedup"], 1.08)
        self.assertEqual(record["perceived_speedup"], 1.5)
        self.assertEqual(record["interventions"], 0)
        self.assertEqual(record["review_min"], 2)
        self.assertEqual(record["verification"], ["tests", "ran"])
        self.assertIs(record["explain_without_looking"], True)
        self.assertEqual(list(record), KEY_ORDER)
        self.assertIn(
            "Elapsed: 18.5 min (estimate 20 min, measured speedup 1.08x)",
            out,
        )

    def test_flags_only_stop_still_prints_elapsed_after_recording(self):
        self.start(at="2026-11-29T09:00:00Z")
        code, out, _ = self.run_cli(
            "stop", "--at", "2026-11-29T09:10:00Z", *self.stop_args()
        )
        self.assertEqual(code, 0)
        self.assertIn("Elapsed: 10.0 min", out)
        self.assertIn("measured speedup 2.00x", out)

    def test_a_stop_within_seconds_has_no_measured_speedup(self):
        self.start(at="2026-11-29T09:00:00Z")
        code, out, _ = self.run_cli(
            "stop", "--at", "2026-11-29T09:00:02Z", *self.stop_args()
        )
        self.assertEqual(code, 0)
        self.assertIn("Elapsed: 0.0 min", out)
        self.assertIn("measured speedup n/a", out)
        (record,) = self.read_records()
        self.assertEqual(record["elapsed_min"], 0)
        self.assertIsNone(record["measured_speedup"])

    def test_measured_speedup_matches_the_stored_elapsed_time(self):
        self.start(at="2026-11-29T09:00:00Z")
        self.run_cli(
            "stop", "--at", "2026-11-29T09:00:20Z", *self.stop_args()
        )
        (record,) = self.read_records()
        self.assertEqual(record["elapsed_min"], 0.3)
        self.assertEqual(
            record["measured_speedup"],
            round(record["estimate_min"] / record["elapsed_min"], 2),
        )

    def test_interactive_stop_asks_perceived_before_showing_elapsed(self):
        self.start(at="2026-11-29T09:00:00Z")
        answers = "2x\n1\n3\ntests, types\nno\n"
        code, out, _ = self.run_cli(
            "stop", "--at", "2026-11-29T09:18:30Z",
            stdin=answers, tty=True,
        )
        self.assertEqual(code, 0)
        question = "Compared with your estimate of 20 min, how fast did " \
                   "this feel? (2 = twice as fast, 1 = as expected, 0.5 " \
                   "= twice as slow):"
        self.assertIn(question, out)
        self.assertLess(out.index(question), out.index("Elapsed:"))
        self.assertLess(out.index("Elapsed:"), out.index("step in"))
        self.assertLess(out.index("step in"), out.index("reviewing"))
        self.assertLess(out.index("reviewing"), out.index("verify"))
        self.assertLess(out.index("verify"), out.index("explain the change"))
        (record,) = self.read_records()
        self.assertEqual(record["perceived_speedup"], 2)
        self.assertEqual(record["verification"], ["tests", "types"])
        self.assertIs(record["explain_without_looking"], False)

    def test_interactive_stop_asks_again_after_a_bad_answer(self):
        self.start(at="2026-11-29T09:00:00Z")
        answers = "fast\n-1\n0.5\n0\n0\nnone\nyes\n"
        code, out, _ = self.run_cli("stop", stdin=answers, tty=True)
        self.assertEqual(code, 0)
        (record,) = self.read_records()
        self.assertEqual(record["perceived_speedup"], 0.5)
        self.assertEqual(record["verification"], [])
        self.assertEqual(out.count("positive number"), 1)
        self.assertEqual(out.count("above zero"), 1)

    def test_stop_without_a_terminal_names_every_missing_flag(self):
        self.start()
        before = self.raw_log()
        code, out, err = self.run_cli("stop", "--perceived", "1.5")
        self.assertEqual(code, 2)
        for flag in ("--interventions", "--review-min", "--verification",
                     "--explain"):
            self.assertIn(flag, err)
        self.assertNotIn("--perceived", err)
        self.assertNotIn("Elapsed", out)
        self.assertEqual(self.raw_log(), before)

    def test_stop_with_input_that_ends_early_writes_nothing(self):
        self.start()
        before = self.raw_log()
        code, _, err = self.run_cli("stop", stdin="1\n", tty=True)
        self.assertEqual(code, 2)
        self.assertIn("input ended", err)
        self.assertEqual(self.raw_log(), before)

    def test_stop_prefers_the_most_recent_entry_of_the_current_repo(self):
        old = self.start("old", "--concurrent", at="2026-11-29T08:00:00Z")
        new = self.start("new", "--concurrent", at="2026-11-29T09:00:00Z")
        self.start("other", repo="elsewhere")
        self.detected_repo = "demo"
        code, _, _ = self.run_cli("stop", *self.stop_args())
        self.assertEqual(code, 0)
        done = {r["id"]: r["stopped_at"] for r in self.read_records()}
        self.assertIsNotNone(done[new])
        self.assertIsNone(done[old])

    def test_stop_takes_the_only_running_entry_anywhere(self):
        entry = self.start()
        self.detected_repo = "somewhere-else"
        code, _, _ = self.run_cli("stop", *self.stop_args())
        self.assertEqual(code, 0)
        self.assertEqual(self.read_records()[0]["id"], entry)
        self.assertIsNotNone(self.read_records()[0]["stopped_at"])

    def test_stop_lists_entries_when_it_cannot_choose(self):
        first = self.start("one", repo="a")
        second = self.start("two", repo="b")
        code, _, err = self.run_cli("stop", *self.stop_args())
        self.assertEqual(code, 1)
        self.assertIn(first, err)
        self.assertIn(second, err)

    def test_stop_with_nothing_running_is_a_runtime_error(self):
        code, _, err = self.run_cli("stop", *self.stop_args())
        self.assertEqual(code, 1)
        self.assertIn("nothing to stop", err)

    def test_stop_twice_is_refused(self):
        entry = self.start()
        self.run_cli("stop", entry, *self.stop_args())
        code, _, err = self.run_cli("stop", entry, *self.stop_args())
        self.assertEqual(code, 1)
        self.assertIn("already stopped", err)

    def test_stop_before_the_start_time_is_a_usage_error(self):
        entry = self.start(at="2026-11-29T09:00:00Z")
        code, _, err = self.run_cli(
            "stop", entry, "--at", "2026-11-29T08:00:00Z", *self.stop_args()
        )
        self.assertEqual(code, 2)
        self.assertIn("earlier than the start", err)

    def test_speedup_answers_accept_an_x_suffix(self):
        entry = self.start()
        self.run_cli("stop", entry, *self.stop_args(**{"--perceived": "3x"}))
        self.assertEqual(self.read_records()[0]["perceived_speedup"], 3)

    def test_a_zero_length_task_has_no_measured_speedup(self):
        entry = self.start(at="2026-11-29T10:00:00Z")
        code, out, _ = self.run_cli("stop", entry, *self.stop_args())
        self.assertEqual(code, 0)
        self.assertIn("measured speedup n/a", out)
        self.assertIsNone(self.read_records()[0]["measured_speedup"])


class IdTests(CliTestCase):
    def test_prefixes_and_ambiguity(self):
        from leverage_log import store
        a = store.new_record("a3f9c2", "a", "demo", "low", "hand", 5,
                             "2026-11-29T09:00:00Z", "0.1.0")
        b = store.new_record("a3e000", "b", "demo", "low", "hand", 5,
                             "2026-11-29T09:00:00Z", "0.1.0")
        self.write_records([a, b])
        code, _, err = self.run_cli("defect", "a3", "--note", "x")
        self.assertEqual(code, 1)
        self.assertIn("ambiguous", err)
        code, _, _ = self.run_cli("defect", "a3f", "--note", "x")
        self.assertEqual(code, 0)
        code, _, _ = self.run_cli("defect", "A3E0", "--note", "y")
        self.assertEqual(code, 0)
        counts = {r["id"]: len(r["defects"]) for r in self.read_records()}
        self.assertEqual(counts, {"a3f9c2": 1, "a3e000": 1})

    def test_unknown_id_is_a_runtime_error(self):
        self.start()
        code, _, err = self.run_cli("defect", "ffffff", "--note", "x")
        self.assertEqual(code, 1)
        self.assertIn("no entry with id", err)

    def test_new_ids_are_unique(self):
        ids = {self.start("t%d" % i, "--concurrent") for i in range(30)}
        self.assertEqual(len(ids), 30)


class DefectTests(CliTestCase):
    def test_defect_appends_with_severity_and_time(self):
        entry = self.start()
        code, out, _ = self.run_cli(
            "defect", entry, "--note", "off by one", "--severity", "high",
            "--at", "2026-11-30T08:00:00Z",
        )
        self.assertEqual(code, 0)
        self.assertIn("1 in total", out)
        self.run_cli("defect", entry, "--note", "second")
        defects = self.read_records()[0]["defects"]
        self.assertEqual(defects[0], {
            "found_at": "2026-11-30T08:00:00Z",
            "note": "off by one",
            "severity": "high",
        })
        self.assertEqual(defects[1]["severity"], "medium")
        self.assertEqual(defects[1]["found_at"], "2026-11-29T10:00:00Z")

    def test_defect_without_note_needs_a_terminal(self):
        entry = self.start()
        code, _, err = self.run_cli("defect", entry)
        self.assertEqual(code, 2)
        self.assertIn("--note", err)

    def test_defect_asks_for_the_note_on_a_terminal(self):
        entry = self.start()
        code, _, _ = self.run_cli("defect", entry, stdin="\nleaks\n",
                                  tty=True)
        self.assertEqual(code, 0)
        self.assertEqual(self.read_records()[0]["defects"][0]["note"],
                         "leaks")


class ListAndPathTests(CliTestCase):
    def test_list_is_newest_first_and_filters(self):
        old = self.start("old task", "--concurrent",
                         at="2026-11-27T09:00:00Z")
        new = self.start("new task", "--concurrent",
                         at="2026-11-28T09:00:00Z")
        self.run_cli("stop", old, "--at", "2026-11-27T09:30:00Z",
                     *self.stop_args())
        _, out, _ = self.run_cli("list")
        rows = out.strip().splitlines()
        self.assertEqual(len(rows), 2)
        self.assertTrue(rows[0].startswith(new))
        self.assertIn("running", rows[0])
        self.assertIn("stopped", rows[1])
        self.assertIn("30.0m", rows[1])
        _, out, _ = self.run_cli("list", "--running")
        self.assertEqual(len(out.strip().splitlines()), 1)
        _, out, _ = self.run_cli("list", "--limit", "1")
        self.assertEqual(len(out.strip().splitlines()), 1)
        _, out, _ = self.run_cli("list", "--repo", "nowhere")
        self.assertEqual(out.strip(), "No entries.")

    def test_list_truncates_long_tasks_and_hides_control_characters(self):
        self.start("x" * 90 + "\tend")
        _, out, _ = self.run_cli("list")
        self.assertTrue(out.rstrip().endswith("..."))
        self.assertNotIn("\t", out)

    def test_path_prints_the_log_location(self):
        _, out, _ = self.run_cli("path")
        self.assertEqual(out.strip(), self.log)

    def test_non_ascii_task_round_trips_through_the_file(self):
        self.start("Prüfe Grüße")
        raw = self.raw_log().decode("utf-8")
        self.assertIn("Prüfe", raw)
        self.assertEqual(self.read_records()[0]["task"], "Prüfe Grüße")
        self.assertEqual(json.loads(raw)["id"], self.read_records()[0]["id"])


class CostStubTests(CliTestCase):
    def test_cost_import_exits_with_status_three(self):
        code, out, err = self.run_cli("cost", "import", "usage.json")
        self.assertEqual(code, 3)
        self.assertEqual(out, "")
        self.assertEqual(
            err.strip(),
            "leverage: cost import is not available yet. Claude Code's "
            "usage export format must be verified before this is built "
            "(Chapter 8).",
        )

    def test_cost_import_needs_no_file_to_explain_itself(self):
        code, _, _ = self.run_cli("cost", "import")
        self.assertEqual(code, 3)

    def test_cost_alone_asks_for_an_action(self):
        code, _, err = self.run_cli("cost")
        self.assertEqual(code, 2)
        self.assertIn("import", err)


class HelpTests(CliTestCase):
    def test_every_command_has_help(self):
        for argv in (["--help"], ["start", "--help"], ["stop", "--help"],
                     ["defect", "--help"], ["list", "--help"],
                     ["report", "--help"], ["cost", "--help"],
                     ["cost", "import", "--help"], ["path", "--help"]):
            code, out, _ = self.run_cli(*argv)
            self.assertEqual(code, 0, argv)
            self.assertIn("usage: leverage", out, argv)

    def test_version(self):
        code, out, _ = self.run_cli("--version")
        self.assertEqual(code, 0)
        self.assertEqual(out.strip(), "leverage 0.1.0")

    def test_no_command_prints_help_and_fails(self):
        code, _, err = self.run_cli()
        self.assertEqual(code, 2)
        self.assertIn("usage: leverage", err)

    def test_unknown_command_is_a_usage_error(self):
        code, _, _ = self.run_cli("frobnicate")
        self.assertEqual(code, 2)


if __name__ == "__main__":
    unittest.main()
