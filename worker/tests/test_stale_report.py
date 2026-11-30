from __future__ import annotations

import json
import sqlite3
from datetime import date

import pytest

from shoal_worker.cli import main
from shoal_worker.db import open_readonly
from shoal_worker.stale_report import find_stale, format_report

TODAY = date(2026, 12, 1)


def add_comment(path, issue_id, created_at):
    conn = sqlite3.connect(path)
    conn.execute(
        "INSERT INTO comments (issue_id, author, body, created_at)"
        " VALUES (?, 'Test', 'Noted.', ?)",
        (issue_id, created_at),
    )
    conn.commit()
    conn.close()


def stale(path, days=30):
    conn = open_readonly(path)
    try:
        return find_stale(conn, TODAY, days)
    finally:
        conn.close()


def test_open_and_in_progress_idle_for_the_window(make_db):
    db = make_db(
        [
            {"id": 1, "updated_at": "2026-10-01T08:00:00.000Z"},
            {
                "id": 2,
                "status": "in_progress",
                "updated_at": "2026-10-02T08:00:00.000Z",
            },
            {
                "id": 3,
                "status": "closed",
                "created_at": "2026-01-01T08:00:00.000Z",
                "closed_at": "2026-02-01T08:00:00.000Z",
            },
            {"id": 4, "updated_at": "2026-11-20T08:00:00.000Z"},
        ]
    )
    assert [i["id"] for i in stale(db)] == [1, 2]


def test_the_window_boundary_is_inclusive(make_db):
    db = make_db(
        [
            {"id": 1, "updated_at": "2026-11-01T23:59:59.000Z"},
            {"id": 2, "updated_at": "2026-11-02T00:00:00.000Z"},
        ]
    )
    assert [(i["id"], i["idle_days"]) for i in stale(db)] == [(1, 30)]


def test_the_latest_comment_counts_as_activity(make_db):
    db = make_db([{"id": 1, "updated_at": "2026-09-01T08:00:00.000Z"}])
    add_comment(db, 1, "2026-11-25T08:00:00.000Z")
    assert stale(db) == []
    assert stale(db, days=5)[0]["last_activity"] == "2026-11-25"


def test_oldest_activity_first_then_id(make_db):
    db = make_db(
        [
            {"id": 3, "updated_at": "2026-09-10T08:00:00.000Z"},
            {"id": 1, "updated_at": "2026-10-10T08:00:00.000Z"},
            {"id": 2, "updated_at": "2026-09-10T09:00:00.000Z"},
        ]
    )
    assert [i["id"] for i in stale(db)] == [2, 3, 1]


def test_text_report_layout():
    issues = [
        {
            "id": 4,
            "title": "Export is slow",
            "status": "open",
            "last_activity": "2026-10-17",
            "idle_days": 45,
        },
        {
            "id": 12,
            "title": "Tidy the CLI help",
            "status": "in_progress",
            "last_activity": "2026-11-01",
            "idle_days": 30,
        },
    ]
    assert format_report(issues, TODAY, 30) == (
        "Stale issues: 2 with no activity for 30 days or more (today 2026-12-01)\n"
        "ID  STATUS       IDLE  LAST ACTIVITY  TITLE\n"
        " 4  open           45  2026-10-17     Export is slow\n"
        "12  in_progress    30  2026-11-01     Tidy the CLI help\n"
    )
    assert format_report([], TODAY, 7) == (
        "No stale issues (7 days or more, today 2026-12-01).\n"
    )


def test_command_prints_json(make_db, capsys):
    db = make_db(
        [{"id": 1, "title": "Old", "updated_at": "2026-10-01T08:00:00.000Z"}]
    )
    code = main(
        ["stale-report", "--db", str(db), "--today", "2026-12-01", "--json"]
    )
    assert code == 0
    assert json.loads(capsys.readouterr().out) == {
        "today": "2026-12-01",
        "days": 30,
        "issues": [
            {
                "id": 1,
                "title": "Old",
                "status": "open",
                "last_activity": "2026-10-01",
                "idle_days": 61,
            }
        ],
        "count": 1,
    }


@pytest.mark.parametrize("raw", ["abc", "0", "3651", "1.5"])
def test_bad_days_is_a_usage_error(make_db, capsys, raw):
    db = make_db([])
    assert main(["stale-report", "--db", str(db), "--days", raw]) == 2
    assert "--days" in capsys.readouterr().err


def test_missing_database_exits_1(tmp_path, capsys):
    code = main(["stale-report", "--db", str(tmp_path / "none.db")])
    assert code == 1
    assert "database not found" in capsys.readouterr().err
