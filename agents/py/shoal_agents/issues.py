"""Reads one issue from fixtures/issues.json. Issue N is the Nth entry,
the id `shoal seed` gives it. No database, no network."""

from __future__ import annotations

import json
from pathlib import Path


class IssueNotFound(Exception):
    pass


def load_issue(root, issue_id: int) -> dict:
    data = json.loads((Path(root) / "fixtures" / "issues.json").read_text("utf-8"))
    rows = data["issues"]
    if not isinstance(issue_id, int) or not 1 <= issue_id <= len(rows):
        raise IssueNotFound(f"no issue {issue_id} (1 to {len(rows)})")
    row = rows[issue_id - 1]
    return {
        "id": issue_id,
        "title": row["title"],
        "body": row["body"],
        "status": row["status"],
        "comments": [
            {"author": c["author"], "body": c["body"]}
            for c in row.get("comments", [])
        ],
    }
