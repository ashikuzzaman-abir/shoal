"""Storage: atomic rewrites, appends, unreadable lines, location."""
import os
import unittest
from pathlib import Path
from unittest import mock

try:
    from .helpers import CliTestCase, make_stopped
except ImportError:
    from helpers import CliTestCase, make_stopped

from leverage_log import store


class StoreTests(CliTestCase):
    def test_default_location_is_dot_leverage_in_the_home_folder(self):
        with mock.patch.dict(os.environ, clear=False):
            os.environ.pop("LEVERAGE_DIR", None)
            self.assertEqual(
                store.log_path(), Path.home() / ".leverage" / "log.jsonl"
            )

    def test_leverage_dir_overrides_the_location(self):
        self.assertEqual(store.log_path(), Path(self.dir) / "log.jsonl")

    def test_append_creates_the_folder_on_first_write(self):
        nested = os.path.join(self.dir, "a", "b")
        with mock.patch.dict(os.environ, {"LEVERAGE_DIR": nested}):
            store.Store().append(make_stopped("aaaaaa"))
        self.assertTrue(os.path.exists(os.path.join(nested, "log.jsonl")))

    def test_append_repairs_a_missing_final_newline(self):
        with open(self.log, "wb") as handle:
            handle.write(b'{"id": "bbbbbb"}')
        store.Store().append(make_stopped("aaaaaa"))
        lines = self.raw_log().split(b"\n")
        self.assertEqual(len(lines), 3)
        self.assertEqual(lines[2], b"")
        self.assertEqual(len(store.Store().load()), 2)

    def test_file_is_lf_only_with_one_object_per_line(self):
        for name in ("aaaaaa", "bbbbbb"):
            store.Store().append(make_stopped(name))
        data = self.raw_log()
        self.assertNotIn(b"\r", data)
        self.assertEqual(data.count(b"\n"), 2)

    def test_rewrite_is_atomic_and_leaves_no_temporary_file(self):
        self.write_records([make_stopped("aaaaaa")])
        db = store.Store()
        lines = db.load()
        changed = dict(lines[0].record, task="changed")
        lines[0].set_record(changed)
        db.save(lines)
        self.assertEqual(self.read_records()[0]["task"], "changed")
        self.assertEqual(os.listdir(self.dir), ["log.jsonl"])

    def test_failed_replace_keeps_the_original_file_intact(self):
        self.write_records([make_stopped("aaaaaa")])
        before = self.raw_log()
        db = store.Store()
        lines = db.load()
        lines[0].set_record(dict(lines[0].record, task="changed"))
        with mock.patch("leverage_log.store.os.replace",
                        side_effect=OSError("disk full")):
            with self.assertRaises(OSError):
                db.save(lines)
        self.assertEqual(self.raw_log(), before)

    def test_rewrite_goes_through_a_temp_file_in_the_same_folder(self):
        self.write_records([make_stopped("aaaaaa")])
        seen = []
        real = os.replace

        def spy(src, dst):
            seen.append((os.path.dirname(src), os.path.basename(src)))
            real(src, dst)

        db = store.Store()
        lines = db.load()
        with mock.patch("leverage_log.store.os.replace", side_effect=spy):
            db.save(lines)
        self.assertEqual(seen, [(self.dir, "log.jsonl.tmp")])

    def test_unreadable_lines_are_kept_verbatim_and_reported_once(self):
        good = make_stopped("aaaaaa")
        junk = b"this is not json"
        also = b"[1, 2, 3]"
        self.write_records([good])
        with open(self.log, "ab") as handle:
            handle.write(junk + b"\n\n" + also + b"\n")
        self.write_records([make_stopped("bbbbbb")])
        code, _, err = self.run_cli("defect", "aaaaaa", "--note", "n")
        self.assertEqual(code, 0)
        self.assertEqual(err.count("skipping unreadable line"), 2)
        self.assertIn("skipping unreadable line 2 in", err)
        self.assertIn("skipping unreadable line 4 in", err)
        raw = self.raw_log().split(b"\n")
        self.assertEqual(raw[1], junk)
        self.assertEqual(raw[2], b"")
        self.assertEqual(raw[3], also)
        self.assertEqual(len(self.read_records()), 2)

    def test_untouched_lines_are_not_reserialised(self):
        odd = b'{"id":"cccccc","task":"hand written",  "repo":"x"}'
        with open(self.log, "wb") as handle:
            handle.write(odd + b"\n")
        self.write_records([make_stopped("aaaaaa")])
        self.run_cli("defect", "aaaaaa", "--note", "n")
        self.assertEqual(self.raw_log().split(b"\n")[0], odd)

    def test_reading_a_missing_file_gives_no_lines(self):
        self.assertEqual(store.Store().load(), [])


if __name__ == "__main__":
    unittest.main()
