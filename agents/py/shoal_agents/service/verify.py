"""Intake: is this delivery real, fresh and new? A port of Chapter 16's
verifySignature, plus the rules of docs/specs/triage-service.md."""

from __future__ import annotations

import hashlib
import hmac
import json
import re

from . import store
from .config import parse_time

ID = re.compile(r"[A-Za-z0-9._:-]{1,100}")
HEX = re.compile(r"[0-9a-f]{64}")


def check_signature(
    secret: str, header: str, body: bytes, now: int, tolerance
) -> str:
    """'' when the header is valid and fresh, else the reason."""
    t, found = None, []
    for part in header.split(","):
        key, _, value = part.strip().partition("=")
        if key == "t" and re.fullmatch(r"\d{1,12}", value):
            t = int(value)
        if key == "v1" and HEX.fullmatch(value):
            found.append(value)
    if t is None or not found:
        return "bad-signature"
    wanted = hmac.new(secret.encode(), f"{t}.".encode() + body, hashlib.sha256)
    if not any(hmac.compare_digest(wanted.hexdigest(), c) for c in found):
        return "bad-signature"
    return "stale" if abs(now - t) > tolerance else ""


def trace_of(delivery: str) -> str:
    return delivery if ID.fullmatch(delivery or "") else "invalid"


def intake(db, state, cfg, secret, body: bytes, signature, delivery, now) -> dict:
    """The reply object. `now` is an ISO time."""
    trace = trace_of(delivery)

    def reply(result, **extra):
        store.log(state, now, trace, "intake", result=result, **extra)
        return {"result": result, "trace_id": trace, **extra}

    seconds = int(parse_time(now).timestamp())
    why = check_signature(
        secret, signature, body, seconds, cfg["tolerance_seconds"]
    )
    if why:
        return reply("rejected", reason=why)
    try:
        payload = json.loads(body.decode("utf-8"))
        signed_id, event = payload["id"], payload["event"]
    except (ValueError, KeyError, TypeError):
        return reply("rejected", reason="bad-payload")
    if not isinstance(signed_id, str) or not ID.fullmatch(signed_id):
        return reply("rejected", reason="bad-payload")
    trace = signed_id
    if delivery != signed_id:
        return reply("rejected", reason="delivery-mismatch")
    if event != "issue.created":
        return reply("ignored", event=str(event)[:40])
    issue = (payload.get("data") or {}).get("issue") or {}
    issue_id = issue.get("id")
    if type(issue_id) is not int or issue_id < 1:
        return reply("rejected", reason="bad-payload")
    job = store.add_job(db, signed_id, issue_id, event, now)
    if job == 0:
        return reply("duplicate")
    return reply("queued", job=job)
