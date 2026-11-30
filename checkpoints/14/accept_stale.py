"""Acceptance tests for feature C of Chapter 14 (docs/specs/stale-report.md).

Standard-library unittest only, so they run where pytest is not installed.
They call the worker's command line entry point, shoal_worker.cli.main, on
a database built from the released migrations, and never import a
stale-report module, so the code can be organised however its author
likes. Run them with npm run checkpoint 14, which uses
checkpoints/lib/run_unittest.py.
"""

from __future__ import annotations

import contextlib
import hashlib
import io
import json
import shutil
import sqlite3
import tempfile
import unittest
from pathlib import Path

from shoal_worker.cli import main

ROOT = Path(__file__).resolve().parents[2]
MIGRATIONS = ROOT / "migrations" / "applied"
TODAY = "2026-12-01"


def build_db(folder, issues, comments=()):
    """issues: (id, title, status, updated_at); comments: (issue_id, at).

    Each call makes a new file in `folder`.
    """
    path = Path(folder) / f"shoal-{len(list(Path(folder).iterdir()))}.db"
    conn = sqlite3.connect(path)
    for file in sorted(MIGRATIONS.glob("*.sql")):
        conn.executescript(file.read_text(encoding="utf-8"))
    for issue_id, title, status, updated in issues:
        closed = updated if status == "closed" else None
        conn.execute(
            "INSERT INTO issues (id, title, body, status, created_at,"
            " updated_at, closed_at) VALUES (?, ?, '', ?, ?, ?, ?)",
            (issue_id, title, status, "2026-01-05T08:00:00.000Z", updated, closed),
        )
    for issue_id, created in comments:
        conn.execute(
            "INSERT INTO comments (issue_id, author, body, created_at)"
            " VALUES (?, 'Test', 'Noted.', ?)",
            (issue_id, created),
        )
    conn.commit()
    conn.close()
    return path


def run(*argv):
    out = io.StringIO()
    err = io.StringIO()
    with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
        try:
            code = main(list(argv))
        except SystemExit as stop:
            code = stop.code if isinstance(stop.code, int) else 1
    return code, out.getvalue(), err.getvalue()


# Ids 1 to 8. With today 2026-12-01 and 30 days, the stale ones are 4
# (45 days), 7 (35 days), 2 (exactly 30 days) and 9 (in progress, 31 days).
STANDARD = [
    (1, "Fresh", "open", "2026-11-30T10:00:00.000Z"),
    (2, "Exactly thirty", "open", "2026-11-01T23:59:00.000Z"),
    (3, "Twenty-nine", "open", "2026-11-02T00:00:00.000Z"),
    (4, "Export is slow", "open", "2026-10-17T12:00:00.000Z"),
    (5, "Closed long ago", "closed", "2026-06-01T08:00:00.000Z"),
    (6, "Old but discussed", "open", "2026-09-01T08:00:00.000Z"),
    (7, "Tidy the CLI help", "open", "2026-10-27T08:00:00.000Z"),
    (9, "Half done", "in_progress", "2026-10-31T08:00:00.000Z"),
]
COMMENTS = [(6, "2026-11-25T08:00:00.000Z"), (7, "2026-10-20T08:00:00.000Z")]


class StaleReportTest(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.mkdtemp(prefix="shoal-ch14-")
        self.addCleanup(shutil.rmtree, self.folder, ignore_errors=True)

    def db(self, issues=STANDARD, comments=COMMENTS):
        return str(build_db(self.folder, issues, comments))

    def json_report(self, *extra, db=None):
        code, out, err = run(
            "stale-report",
            "--db",
            db or self.db(),
            "--today",
            TODAY,
            "--json",
            *extra,
        )
        self.assertEqual((code, err), (0, ""))
        return json.loads(out)

    def test_lists_open_and_in_progress_idle_for_the_window_oldest_first(self):
        report = self.json_report()
        self.assertEqual([i["id"] for i in report["issues"]], [4, 7, 9, 2])
        self.assertEqual(report["count"], 4)
        self.assertEqual(report["today"], TODAY)
        self.assertEqual(report["days"], 30)

    def test_json_items_carry_the_last_activity_and_idle_days(self):
        report = self.json_report()
        self.assertEqual(
            report["issues"][0],
            {
                "id": 4,
                "title": "Export is slow",
                "status": "open",
                "last_activity": "2026-10-17",
                "idle_days": 45,
            },
        )
        self.assertEqual(
            [(i["last_activity"], i["idle_days"]) for i in report["issues"]],
            [
                ("2026-10-17", 45),
                ("2026-10-27", 35),
                ("2026-10-31", 31),
                ("2026-11-01", 30),
            ],
        )

    def test_a_comment_counts_as_activity(self):
        ids = [i["id"] for i in self.json_report()["issues"]]
        self.assertNotIn(6, ids)

    def test_a_later_comment_wins_over_an_older_update(self):
        issues = [(1, "Talked about", "open", "2026-08-01T08:00:00.000Z")]
        comments = [(1, "2026-10-01T08:00:00.000Z")]
        code, out, _ = run(
            "stale-report",
            "--db",
            self.db(issues, comments),
            "--today",
            TODAY,
            "--json",
        )
        self.assertEqual(code, 0)
        item = json.loads(out)["issues"][0]
        self.assertEqual(
            (item["last_activity"], item["idle_days"]), ("2026-10-01", 61)
        )

    def test_days_moves_the_window(self):
        ids = [i["id"] for i in self.json_report("--days", "40")["issues"]]
        self.assertEqual(ids, [4])
        ids = [i["id"] for i in self.json_report("--days", "1")["issues"]]
        self.assertEqual(ids, [4, 7, 9, 2, 3, 6, 1])

    def test_text_output(self):
        code, out, err = run("stale-report", "--db", self.db(), "--today", TODAY)
        self.assertEqual((code, err), (0, ""))
        self.assertEqual(
            out,
            "Stale issues: 4 with no activity for 30 days or more"
            " (today 2026-12-01)\n"
            "ID  STATUS       IDLE  LAST ACTIVITY  TITLE\n"
            " 4  open           45  2026-10-17     Export is slow\n"
            " 7  open           35  2026-10-27     Tidy the CLI help\n"
            " 9  in_progress    31  2026-10-31     Half done\n"
            " 2  open           30  2026-11-01     Exactly thirty\n",
        )

    def test_text_output_when_nothing_is_stale(self):
        code, out, _ = run(
            "stale-report", "--db", self.db(STANDARD[:1], ()), "--today", TODAY
        )
        self.assertEqual(code, 0)
        self.assertEqual(
            out, "No stale issues (30 days or more, today 2026-12-01).\n"
        )

    def test_wide_ids_widen_the_column(self):
        issues = [(1234, "Wide", "open", "2026-01-01T08:00:00.000Z")]
        code, out, _ = run(
            "stale-report", "--db", self.db(issues, ()), "--today", TODAY
        )
        self.assertEqual(code, 0)
        lines = out.splitlines()
        self.assertEqual(lines[1], "  ID  STATUS       IDLE  LAST ACTIVITY  TITLE")
        self.assertEqual(lines[2], "1234  open          334  2026-01-01     Wide")

    def test_bad_days_is_a_usage_mistake(self):
        db = self.db()
        for bad in ("abc", "0", "3651", "2.5", "-3"):
            code, out, err = run("stale-report", "--db", db, "--days", bad)
            self.assertEqual(code, 2, bad)
            self.assertEqual(out, "", bad)
            self.assertIn("--days", err, bad)

    def test_bad_today_is_a_usage_mistake(self):
        code, _, err = run(
            "stale-report", "--db", self.db(), "--today", "2026-02-30"
        )
        self.assertEqual(code, 2)
        self.assertIn("--today", err)

    def test_a_missing_database_exits_1(self):
        missing = str(Path(self.folder) / "nothing.db")
        code, out, err = run("stale-report", "--db", missing)
        self.assertEqual((code, out), (1, ""))
        self.assertIn("database not found", err)

    def test_the_database_is_not_changed(self):
        db = self.db()
        before = hashlib.sha256(Path(db).read_bytes()).hexdigest()
        self.json_report(db=db)
        run("stale-report", "--db", db, "--today", TODAY)
        after = hashlib.sha256(Path(db).read_bytes()).hexdigest()
        self.assertEqual(before, after)


if __name__ == "__main__":
    unittest.main()
