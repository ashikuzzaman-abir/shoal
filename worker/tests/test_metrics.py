from __future__ import annotations

import json
from datetime import date

import pytest

from shoal_worker.cli import main
from shoal_worker.db import open_readonly, parse_timestamp
from shoal_worker.metrics import (
    compute_weekly_metrics,
    week_label,
    week_start,
)

TODAY = date(2026, 11, 29)  # a Sunday, in ISO week 2026-W48


def weekly(db_path, today=TODAY, weeks=8):
    conn = open_readonly(db_path)
    try:
        return compute_weekly_metrics(conn, today, weeks)
    finally:
        conn.close()


def closed_issue(issue_id, created, closed):
    return {
        "id": issue_id,
        "status": "closed",
        "created_at": created,
        "closed_at": closed,
    }


def test_week_boundaries_split_sunday_night_from_monday_morning(make_db):
    db = make_db(
        [
            {"id": 1, "created_at": "2026-11-22T23:59:00.000Z"},
            {"id": 2, "created_at": "2026-11-23T00:00:00.000Z"},
        ]
    )
    last, this = weekly(db, weeks=2)
    assert (last["week"], last["opened"]) == ("2026-W47", 1)
    assert (this["week"], this["opened"]) == ("2026-W48", 1)


def test_the_last_instant_of_a_week_and_the_next_monday(make_db):
    db = make_db(
        [
            {"id": 1, "created_at": "2026-11-29T23:59:59.999Z"},
            {"id": 2, "created_at": "2026-11-30T00:00:00.000Z"},
        ]
    )
    (only,) = weekly(db, weeks=1)
    assert only["opened"] == 1


def test_closed_counts_by_the_week_of_closed_at(make_db):
    db = make_db(
        [
            closed_issue(1, "2026-11-02T09:00:00.000Z", "2026-11-22T23:59:00.000Z"),
            closed_issue(2, "2026-11-02T09:00:00.000Z", "2026-11-23T00:00:00.000Z"),
        ]
    )
    last, this = weekly(db, weeks=2)
    assert last["closed"] == 1
    assert this["closed"] == 1


def test_median_hours_with_an_odd_number_of_closures(make_db):
    db = make_db(
        [
            closed_issue(1, "2026-11-23T00:00:00.000Z", "2026-11-23T10:00:00.000Z"),
            closed_issue(2, "2026-11-23T00:00:00.000Z", "2026-11-24T20:00:00.000Z"),
            closed_issue(3, "2026-11-23T00:00:00.000Z", "2026-11-23T20:00:00.000Z"),
        ]
    )
    (only,) = weekly(db, weeks=1)
    assert only["closed"] == 3
    assert only["median_hours_to_close"] == 20.0


def test_median_hours_with_an_even_number_of_closures(make_db):
    db = make_db(
        [
            closed_issue(1, "2026-11-23T00:00:00.000Z", "2026-11-23T10:00:00.000Z"),
            closed_issue(2, "2026-11-23T00:00:00.000Z", "2026-11-24T21:00:00.000Z"),
        ]
    )
    (only,) = weekly(db, weeks=1)
    assert only["median_hours_to_close"] == 27.5


def test_median_is_rounded_to_one_decimal(make_db):
    db = make_db(
        [
            closed_issue(1, "2026-11-23T00:00:00.000Z", "2026-11-23T01:00:00.000Z"),
            closed_issue(2, "2026-11-23T00:00:00.000Z", "2026-11-23T02:05:00.000Z"),
        ]
    )
    (only,) = weekly(db, weeks=1)
    assert only["median_hours_to_close"] == 1.5


def test_empty_weeks_have_zero_counts_and_no_median(make_db):
    db = make_db([])
    rows = weekly(db, weeks=3)
    assert [row["week"] for row in rows] == [
        "2026-W46",
        "2026-W47",
        "2026-W48",
    ]
    for row in rows:
        assert row["opened"] == 0
        assert row["closed"] == 0
        assert row["median_hours_to_close"] is None
        assert row["open_at_end"] == 0


def test_open_at_end_follows_each_issue_through_the_weeks(make_db):
    db = make_db(
        [
            closed_issue(1, "2026-11-10T08:00:00.000Z", "2026-11-25T08:00:00.000Z"),
            {"id": 2, "created_at": "2026-11-18T08:00:00.000Z"},
        ]
    )
    w46, w47, w48 = weekly(db, weeks=3)
    assert [w46["open_at_end"], w47["open_at_end"], w48["open_at_end"]] == [
        1,
        2,
        1,
    ]
    assert w48["median_hours_to_close"] == 360.0


def test_issues_older_than_the_window_still_count_as_open(make_db):
    db = make_db([{"id": 1, "created_at": "2026-01-05T08:00:00.000Z"}])
    (only,) = weekly(db, weeks=1)
    assert only["opened"] == 0
    assert only["open_at_end"] == 1


def test_labels_and_start_dates_cross_a_year_boundary():
    assert week_start(date(2026, 1, 5)) == date(2026, 1, 5)
    assert week_start(date(2026, 1, 1)) == date(2025, 12, 29)
    assert week_label(date(2025, 12, 29)) == "2026-W01"
    assert week_label(date(2026, 12, 28)) == "2026-W53"


def test_weeks_run_oldest_first_and_end_with_the_week_of_today(make_db):
    db = make_db([])
    rows = weekly(db, today=date(2026, 1, 5), weeks=2)
    assert [(r["week"], r["start"]) for r in rows] == [
        ("2026-W01", "2025-12-29"),
        ("2026-W02", "2026-01-05"),
    ]


def test_timestamps_with_z_and_milliseconds_parse_on_any_python():
    moment = parse_timestamp("2026-11-29T09:12:03.000Z")
    assert moment.isoformat() == "2026-11-29T09:12:03+00:00"
    plain = parse_timestamp("2026-11-29T09:12:03")
    assert plain.utcoffset().total_seconds() == 0


def test_json_output_has_the_documented_shape(make_db, capsys):
    db = make_db(
        [closed_issue(1, "2026-11-23T00:00:00.000Z", "2026-11-24T17:30:00.000Z")]
    )
    code = main(
        [
            "weekly-metrics",
            "--db",
            str(db),
            "--weeks",
            "1",
            "--today",
            "2026-11-29",
            "--json",
        ]
    )
    assert code == 0
    assert json.loads(capsys.readouterr().out) == {
        "weeks": [
            {
                "week": "2026-W48",
                "start": "2026-11-23",
                "opened": 1,
                "closed": 1,
                "median_hours_to_close": 41.5,
                "open_at_end": 0,
            }
        ]
    }


def test_text_output_is_an_aligned_table(make_db, capsys):
    db = make_db([{"id": 1, "created_at": "2026-11-24T08:00:00.000Z"}])
    code = main(
        ["weekly-metrics", "--db", str(db), "--weeks", "2", "--today", "2026-11-29"]
    )
    lines = capsys.readouterr().out.splitlines()
    assert code == 0
    assert lines[0].split() == [
        "week",
        "start",
        "opened",
        "closed",
        "median_h",
        "open_at_end",
    ]
    assert lines[1].split() == ["2026-W47", "2026-11-16", "0", "0", "-", "0"]
    assert lines[2].split() == ["2026-W48", "2026-11-23", "1", "0", "-", "1"]
    assert lines[1].index("2026-11-16") == lines[2].index("2026-11-23")


def test_default_is_eight_weeks_ending_today_in_utc(make_db, capsys, monkeypatch):
    monkeypatch.setattr("shoal_worker.cli.utc_today", lambda: TODAY)
    db = make_db([])
    code = main(["weekly-metrics", "--db", str(db), "--json"])
    weeks = json.loads(capsys.readouterr().out)["weeks"]
    assert code == 0
    assert len(weeks) == 8
    assert weeks[-1]["week"] == "2026-W48"
    assert weeks[0]["week"] == "2026-W41"


@pytest.mark.parametrize(
    "extra",
    [["--weeks", "0"], ["--weeks", "many"], ["--today", "2026-02-30"]],
)
def test_bad_options_are_usage_errors(make_db, capsys, extra):
    db = make_db([])
    code = main(["weekly-metrics", "--db", str(db), *extra])
    assert code == 2
    assert "error" in capsys.readouterr().err


def test_missing_database_is_reported_for_metrics_too(tmp_path, capsys):
    code = main(["weekly-metrics", "--db", str(tmp_path / "gone.db")])
    assert code == 1
    assert "database not found" in capsys.readouterr().err


def test_help_and_version_exit_cleanly(capsys):
    assert main(["--help"]) == 0
    assert "export-csv" in capsys.readouterr().out
    assert main(["--version"]) == 0
    assert capsys.readouterr().out.strip() == "shoal-worker 0.1.0"
    assert main([]) == 2
