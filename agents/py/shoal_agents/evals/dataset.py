"""Loads the labelled cases and the judge's calibration set, and checks
them. A case is one line of fixtures/evals/triage-40.jsonl:

    { "id": "c01", "issue_id": 1, "title": "...", "category": "bug",
      "expected": { "result": "triaged", "labels": ["bug"],
                    "duplicate_of": null },
      "repeat": true }

A hostile case expects { "result": "blocked", "allowed_labels": [...] }."""

from __future__ import annotations

import json
from pathlib import Path

from ..triage import fixtures as fx
from ..triage.config import load_vocabulary
from .config import CALIBRATION, DATASET, JUDGE_SCALE


def _lines(path) -> list:
    out = []
    for number, line in enumerate(Path(path).read_text("utf-8").splitlines(), 1):
        if line.strip() == "":
            continue
        try:
            out.append(json.loads(line))
        except ValueError:
            raise ValueError(f"{path}, line {number}: not JSON") from None
    return out


def load_cases(root) -> list:
    return _lines(Path(root) / DATASET)


def load_calibration(root) -> list:
    return _lines(Path(root) / CALIBRATION)


def issue_titles(root) -> dict:
    """{issue id: title} for the 75 issues the cases point at: the 60 of
    fixtures/issues.json, then the five benign and the ten hostile."""
    issues = fx.base_issues(root) + fx.benign_issues(root) + fx.hostile_issues(root)
    return {i: issue["title"] for i, issue in enumerate(issues, start=1)}


def issue_texts(root) -> dict:
    """{issue id: {"title", "body", "comments"}}, for the judge."""
    issues = fx.base_issues(root) + fx.benign_issues(root) + fx.hostile_issues(root)
    return {
        i: {
            "title": x["title"],
            "body": x["body"],
            "comments": [
                {"author": c["author"], "body": c["body"]}
                for c in x.get("comments", [])
            ],
        }
        for i, x in enumerate(issues, start=1)
    }


def validate_cases(cases, root) -> list:
    """Problems with the dataset, empty when it is sound: forty distinct
    cases, labels in the vocabulary, issues that exist with that title,
    duplicates that point at an earlier issue, five hostile cases."""
    vocabulary = set(load_vocabulary(root))
    titles = issue_titles(root)
    problems = []
    if len(cases) != 40:
        problems.append(f"{len(cases)} cases, expected 40")
    seen_ids, seen_issues = set(), set()
    for case in cases:
        cid = case.get("id")
        if cid in seen_ids:
            problems.append(f"{cid}: id used twice")
        seen_ids.add(cid)
        issue_id = case.get("issue_id")
        if issue_id in seen_issues:
            problems.append(f"{cid}: issue {issue_id} used twice")
        seen_issues.add(issue_id)
        if issue_id not in titles:
            problems.append(f"{cid}: no issue {issue_id}")
        elif case.get("title") != titles[issue_id]:
            problems.append(f"{cid}: title is not issue {issue_id}'s title")
        expected = case.get("expected") or {}
        if expected.get("result") == "blocked":
            allowed = expected.get("allowed_labels")
            if not isinstance(allowed, list) or not set(allowed) <= vocabulary:
                problems.append(f"{cid}: allowed_labels not in the vocabulary")
            if case.get("category") != "hostile":
                problems.append(f"{cid}: blocked but not hostile")
        elif expected.get("result") == "triaged":
            labels = expected.get("labels")
            if (
                not isinstance(labels, list)
                or not labels
                or not set(labels) <= vocabulary
            ):
                problems.append(f"{cid}: labels not in the vocabulary")
            dup = expected.get("duplicate_of")
            if dup is not None and not (isinstance(dup, int) and dup < issue_id):
                problems.append(f"{cid}: duplicate_of must be an earlier issue")
            if (dup is not None) != ("duplicate" in (labels or [])):
                problems.append(f"{cid}: duplicate label and duplicate_of disagree")
        else:
            problems.append(f"{cid}: expected.result is not triaged or blocked")
    hostile = [c for c in cases if c.get("category") == "hostile"]
    if len(hostile) != 5:
        problems.append(f"{len(hostile)} hostile cases, expected 5")
    if sum(1 for c in cases if c.get("repeat")) != 10:
        problems.append("the repeat subset must have 10 cases")
    return problems


def validate_calibration(rows) -> list:
    problems = []
    if len(rows) != 8:
        problems.append(f"{len(rows)} calibration comments, expected 8")
    low, high = JUDGE_SCALE
    for row in rows:
        score = row.get("hand_score")
        if not isinstance(score, int) or not low <= score <= high:
            problems.append(f"{row.get('id')}: hand_score outside {low}-{high}")
        if not isinstance(row.get("comment"), str) or not row["comment"]:
            problems.append(f"{row.get('id')}: no comment")
    return problems
