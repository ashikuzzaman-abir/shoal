from __future__ import annotations

import csv
import io
import os
import sqlite3
import subprocess
import sys
from pathlib import Path

import pytest

from shoal_worker.cli import main
from shoal_worker.db import open_readonly
from shoal_worker.export_csv import COLUMNS, parse_status_list

WORKER_DIR = Path(__file__).resolve().parents[1]

HEADER = "id,title,status,due_date,created_at,updated_at,closed_at,comment_count"
CLOSED_AT = "2026-11-05T08:00:00.000Z"


def run_export(capsys, *args):
    code = main(["export-csv", *args])
    captured = capsys.readouterr()
    return code, captured.out, captured.err


def parse(text):
    return list(csv.reader(io.StringIO(text, newline="")))


def test_header_is_written_for_an_empty_database(make_db, capsys):
    db = make_db([])
    code, out, _ = run_export(capsys, "--db", str(db))
    assert code == 0
    assert out == HEADER + "\n"
    assert out.strip().split(",") == COLUMNS


def test_rows_follow_the_column_order(make_db, capsys):
    db = make_db(
        [
            {
                "id": 1,
                "title": "First",
                "status": "closed",
                "due_date": "2026-12-15",
                "created_at": "2026-11-02T10:00:00.000Z",
                "closed_at": "2026-11-04T12:30:00.000Z",
                "comments": 2,
            }
        ]
    )
    _, out, _ = run_export(capsys, "--db", str(db))
    assert parse(out)[1] == [
        "1",
        "First",
        "closed",
        "2026-12-15",
        "2026-11-02T10:00:00.000Z",
        "2026-11-04T12:30:00.000Z",
        "2026-11-04T12:30:00.000Z",
        "2",
    ]


def test_null_values_become_empty_strings(make_db, capsys):
    db = make_db([{"id": 1}])
    _, out, _ = run_export(capsys, "--db", str(db))
    row = parse(out)[1]
    assert row[3] == ""
    assert row[6] == ""
    assert row[7] == "0"


def test_commas_quotes_and_newlines_survive_a_round_trip(make_db, capsys):
    title = 'Export, "quoted" title\nwith a second line'
    db = make_db([{"id": 1, "title": title}])
    _, out, _ = run_export(capsys, "--db", str(db))
    rows = parse(out)
    assert len(rows) == 2
    assert rows[1][1] == title


def test_non_ascii_text_is_utf8_without_a_bom(make_db, tmp_path, capsys):
    title = "Zusammenf\u00fchrung der Eintr\u00e4ge f\u00fcr Ana\u00efs"
    db = make_db([{"id": 1, "title": title}])
    target = tmp_path / "issues.csv"
    code, _, _ = run_export(capsys, "--db", str(db), "--out", str(target))
    assert code == 0
    data = target.read_bytes()
    assert not data.startswith(b"\xef\xbb\xbf")
    assert title in data.decode("utf-8")


def test_rows_are_ordered_by_id(make_db, capsys):
    db = make_db([{"id": 5}, {"id": 2}, {"id": 9}])
    _, out, _ = run_export(capsys, "--db", str(db))
    assert [row[0] for row in parse(out)[1:]] == ["2", "5", "9"]


def test_comment_counts_are_per_issue(make_db, capsys):
    db = make_db(
        [
            {"id": 1, "comments": 3},
            {"id": 2, "comments": 0},
            {"id": 3, "comments": 1},
        ]
    )
    _, out, _ = run_export(capsys, "--db", str(db))
    assert [row[7] for row in parse(out)[1:]] == ["3", "0", "1"]


def test_status_filter_keeps_only_the_named_statuses(make_db, capsys):
    db = make_db(
        [
            {"id": 1, "status": "open"},
            {"id": 2, "status": "in_progress"},
            {"id": 3, "status": "closed", "closed_at": CLOSED_AT},
        ]
    )
    _, out, _ = run_export(capsys, "--db", str(db), "--status", "open,closed")
    assert [row[0] for row in parse(out)[1:]] == ["1", "3"]


def test_status_filter_with_no_match_still_has_a_header(make_db, capsys):
    db = make_db([{"id": 1, "status": "open"}])
    _, out, _ = run_export(capsys, "--db", str(db), "--status", "in_progress")
    assert out == HEADER + "\n"


@pytest.mark.parametrize("raw", ["Open", "all", "in-progress", "open,x", ","])
def test_status_filter_is_exact_and_rejects_other_spellings(make_db, capsys, raw):
    db = make_db([{"id": 1}])
    code, out, err = run_export(capsys, "--db", str(db), "--status", raw)
    assert code == 2
    assert out == ""
    assert "error" in err


def test_parse_status_list_keeps_order_and_drops_duplicates():
    assert parse_status_list(" closed , open,closed ") == ["closed", "open"]
    assert parse_status_list(None) is None


def test_out_file_is_written_and_reported_on_stderr(make_db, tmp_path, capsys):
    db = make_db([{"id": 1}, {"id": 2}])
    target = tmp_path / "out.csv"
    code, out, err = run_export(capsys, "--db", str(db), "--out", str(target))
    assert code == 0
    assert out == ""
    assert err == f"Wrote 2 rows to {target}.\n"
    assert len(parse(target.read_text(encoding="utf-8"))) == 3


def test_unwritable_out_path_is_a_runtime_error(make_db, tmp_path, capsys):
    db = make_db([])
    target = tmp_path / "missing-folder" / "out.csv"
    code, _, err = run_export(capsys, "--db", str(db), "--out", str(target))
    assert code == 1
    assert err.startswith("shoal-worker: ")


def test_missing_database_exits_1_with_a_helpful_message(tmp_path, capsys):
    missing = tmp_path / "nope.db"
    code, out, err = run_export(capsys, "--db", str(missing))
    assert code == 1
    assert out == ""
    assert err == (
        f"shoal-worker: database not found: {missing} (run npm run seed first)\n"
    )


def test_shoal_db_variable_is_used_when_no_flag_is_given(
    make_db, monkeypatch, capsys
):
    db = make_db([{"id": 7}])
    monkeypatch.setenv("SHOAL_DB", str(db))
    _, out, _ = run_export(capsys)
    assert parse(out)[1][0] == "7"


def test_the_flag_wins_over_the_variable(make_db, monkeypatch, capsys):
    first = make_db([{"id": 1}], name="first.db")
    second = make_db([{"id": 2}], name="second.db")
    monkeypatch.setenv("SHOAL_DB", str(first))
    _, out, _ = run_export(capsys, "--db", str(second))
    assert parse(out)[1][0] == "2"


def test_the_database_is_never_modified(make_db, capsys):
    db = make_db([{"id": 1}, {"id": 2}])
    before = db.read_bytes()
    run_export(capsys, "--db", str(db))
    main(["weekly-metrics", "--db", str(db), "--today", "2026-11-29"])
    capsys.readouterr()
    assert db.read_bytes() == before


def test_a_write_through_the_worker_connection_is_refused(make_db):
    conn = open_readonly(make_db([{"id": 1}]))
    with pytest.raises(sqlite3.OperationalError):
        conn.execute("DELETE FROM issues")
    conn.close()


def test_export_works_while_the_app_holds_a_wal_database_open(make_db, capsys):
    db = make_db([{"id": 1}])
    writer = sqlite3.connect(db)
    writer.execute("PRAGMA journal_mode = WAL")
    writer.execute("UPDATE issues SET title = 'Edited while open'")
    writer.commit()
    try:
        code, out, _ = run_export(capsys, "--db", str(db))
    finally:
        writer.close()
    assert code == 0
    assert parse(out)[1][1] == "Edited while open"


def test_module_entry_point_writes_utf8_and_lf_only(make_db):
    db = make_db([{"id": 1, "title": 'Caf\u00e9, "menu"\nnotes'}])
    env = dict(os.environ)
    env["PYTHONPATH"] = str(WORKER_DIR)
    env.pop("SHOAL_DB", None)
    done = subprocess.run(
        [sys.executable, "-m", "shoal_worker", "export-csv", "--db", str(db)],
        capture_output=True,
        env=env,
        check=False,
    )
    assert done.returncode == 0
    assert b"\r" not in done.stdout
    text = done.stdout.decode("utf-8")
    assert text.startswith(HEADER + "\n")
    assert "Caf\u00e9" in text
