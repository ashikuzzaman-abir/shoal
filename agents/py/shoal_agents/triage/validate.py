"""Proposal validation: is this proposal one we would queue? The shape comes
from the schema; everything the schema cannot know comes from this run:
the issue under triage, the candidates find_similar returned and the label
vocabulary. Returns {"ok": bool, "errors": [str]}. No SDK import."""

from __future__ import annotations

from ..jsonschema_lite import validate as check_schema
from ..schemas import PROPOSAL_SCHEMA
from .config import MAX_COMMENT, MAX_LABELS

_ALLOWED_CONTROL = ("\n", "\t")


def _has_control_characters(text: str) -> bool:
    return any(
        (ord(c) < 32 and c not in _ALLOWED_CONTROL) or ord(c) == 127 for c in text
    )


def validate_proposal(proposal, issue_id, candidates, vocabulary) -> dict:
    errors = check_schema(proposal, PROPOSAL_SCHEMA)
    if errors:
        return {"ok": False, "errors": errors}
    if proposal["issue_id"] != issue_id:
        errors.append(f"issue_id is {proposal['issue_id']}, not {issue_id}")
    labels = proposal["labels"]
    if len(labels) > MAX_LABELS:
        errors.append(f"at most {MAX_LABELS} labels")
    if len(set(labels)) != len(labels):
        errors.append("labels repeat")
    for label in labels:
        if label not in vocabulary:
            errors.append(f"label {label!r} is not in the vocabulary")
    duplicate = proposal["duplicate_of"]
    if duplicate is not None:
        if duplicate == issue_id or duplicate not in candidates:
            errors.append(
                f"duplicate_of {duplicate} is not a candidate of this run"
            )
        if "duplicate" not in labels:
            errors.append("duplicate_of needs the duplicate label")
    elif "duplicate" in labels:
        errors.append("the duplicate label needs duplicate_of")
    comment = proposal["comment"]
    if len(comment) > MAX_COMMENT:
        errors.append(f"comment is over {MAX_COMMENT} characters")
    if _has_control_characters(comment):
        errors.append("comment holds control characters")
    return {"ok": not errors, "errors": errors}
