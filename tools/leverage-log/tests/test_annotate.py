"""annotate: two optional keys, added after the fact, schema unchanged."""
import json
import unittest

try:
    from .helpers import CliTestCase, make_stopped
except ImportError:
    from helpers import CliTestCase, make_stopped

from leverage_log import store


class AnnotateTests(CliTestCase):
    def finished(self, **kw):
        entry_id = self.start(**kw)
        code, _, err = self.run_cli("stop", *self.stop_args())
        self.assertEqual(code, 0, err)
        return entry_id

    def test_adds_both_keys_after_tool_version(self):
        entry_id = self.finished()
        code, out, _ = self.run_cli(
            "annotate", entry_id, "--activity", "bugfix", "--outcome",
            "merged")
        self.assertEqual(code, 0)
        self.assertIn("activity bugfix, outcome merged", out)
        (record,) = self.read_records()
        self.assertEqual(record["activity"], "bugfix")
        self.assertEqual(record["outcome"], "merged")
        self.assertEqual(record["schema"], 1)
        self.assertEqual(list(record)[-2:], ["activity", "outcome"])

    def test_either_key_alone_and_a_later_change(self):
        entry_id = self.finished()
        self.run_cli("annotate", entry_id, "--activity", "feature")
        (record,) = self.read_records()
        self.assertEqual(record["activity"], "feature")
        self.assertNotIn("outcome", record)
        self.run_cli("annotate", entry_id, "--outcome", "abandoned")
        self.run_cli("annotate", entry_id, "--activity", "refactor")
        (record,) = self.read_records()
        self.assertEqual(record["activity"], "refactor")
        self.assertEqual(record["outcome"], "abandoned")

    def test_a_prefix_is_enough_and_a_running_entry_can_be_annotated(self):
        entry_id = self.start()
        code, _, _ = self.run_cli(
            "annotate", entry_id[:3], "--activity", "config")
        self.assertEqual(code, 0)
        (record,) = self.read_records()
        self.assertEqual(record["activity"], "config")
        self.assertIsNone(record["stopped_at"])

    def test_nothing_to_say_is_a_usage_error(self):
        entry_id = self.finished()
        before = self.raw_log()
        code, _, err = self.run_cli("annotate", entry_id)
        self.assertEqual(code, 2)
        self.assertIn("--activity", err)
        self.assertEqual(self.raw_log(), before)

    def test_unknown_words_and_ids_change_nothing(self):
        entry_id = self.finished()
        before = self.raw_log()
        code, _, err = self.run_cli(
            "annotate", entry_id, "--activity", "dancing")
        self.assertEqual(code, 2)
        self.assertIn("activity must be one of", err)
        code, _, err = self.run_cli(
            "annotate", entry_id, "--outcome", "shipped")
        self.assertEqual(code, 2)
        code, _, err = self.run_cli(
            "annotate", "ffffff", "--activity", "bugfix")
        self.assertEqual(code, 1)
        self.assertIn("no entry with id", err)
        self.assertEqual(self.raw_log(), before)

    def test_older_records_and_other_lines_are_kept_byte_for_byte(self):
        old = make_stopped("b00001")
        db = store.Store()
        db.append(old)
        with open(self.log, "ab") as handle:
            handle.write(b"not json at all\n")
        db.append(make_stopped("b00002"))
        code, _, _ = self.run_cli(
            "annotate", "b00002", "--activity", "review")
        self.assertEqual(code, 0)
        lines = self.raw_log().split(b"\n")
        self.assertEqual(json.loads(lines[0]), old)
        self.assertEqual(lines[1], b"not json at all")
        self.assertEqual(json.loads(lines[2])["activity"], "review")

    def test_every_documented_activity_is_accepted(self):
        entry_id = self.finished()
        for name in ("feature", "bugfix", "refactor", "review", "config",
                     "agent-build", "other"):
            code, _, err = self.run_cli(
                "annotate", entry_id, "--activity", name)
            self.assertEqual(code, 0, err)

    def test_list_unannotated_leaves_out_annotated_entries(self):
        first = self.finished()
        self.run_cli("annotate", first, "--activity", "bugfix")
        second = self.finished(task="Second task")
        code, out, _ = self.run_cli("list", "--unannotated")
        self.assertEqual(code, 0)
        self.assertIn(second, out)
        self.assertNotIn(first, out)

    def test_help_names_the_activities(self):
        code, out, _ = self.run_cli("annotate", "--help")
        self.assertEqual(code, 0)
        for name in ("agent-build", "merged", "abandoned"):
            self.assertIn(name, out)


if __name__ == "__main__":
    unittest.main()
