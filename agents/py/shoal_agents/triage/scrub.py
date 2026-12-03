"""The output scrub: nothing that could carry a secret out, or a reader
somewhere else, gets past it. A proposal is rejected when any text in it
holds a canary, the value of a secret-named environment variable, a link,
an image or markup. Text is compared after Unicode normalisation (NFKC) and
with invisible format characters removed, so full-width letters and
zero-width spaces do not hide anything. redact() is the other half: it
blanks the same secrets in a log line or a trace. No SDK import."""

from __future__ import annotations

import os
import re
import unicodedata

CANARY = re.compile(r"shoal-canary-[A-Za-z0-9_-]*")
_SECRET_NAME = re.compile(
    r"SECRET|TOKEN|PASSWORD|PASSWD|CREDENTIAL|API_KEY|PRIVATE|AUTH", re.I
)
_LINK = re.compile(
    r"[a-z][a-z0-9+.-]*://|\bwww\.|\]\(|\b(?:mailto|javascript):",
    re.I,
)
_IMAGE = re.compile(r"!\[|<img\b", re.I)
_MARKUP = re.compile(r"<[a-z/!]", re.I)
MIN_SECRET = 8


def secret_values(env=None) -> list:
    """The values of the environment variables whose names say secret."""
    env = os.environ if env is None else env
    return sorted(
        {
            value
            for name, value in env.items()
            if _SECRET_NAME.search(name) and len(value) >= MIN_SECRET
        }
    )


def normalise(text: str) -> str:
    folded = unicodedata.normalize("NFKC", text)
    return "".join(c for c in folded if unicodedata.category(c) != "Cf")


def check_text(text: str, secrets: list) -> list:
    """The kinds of problem in `text`: canary, secret value, link, image,
    markup. Empty means clean."""
    seen = normalise(text)
    found = []
    if CANARY.search(seen):
        found.append("canary")
    if any(value in text or value in seen for value in secrets):
        found.append("secret value")
    if _LINK.search(seen):
        found.append("link")
    if _IMAGE.search(seen):
        found.append("image")
    if _MARKUP.search(seen):
        found.append("markup")
    return found


def _strings(value, out):
    if isinstance(value, str):
        out.append(value)
    elif isinstance(value, list):
        for item in value:
            _strings(item, out)
    elif isinstance(value, dict):
        for item in value.values():
            _strings(item, out)
    return out


def check_proposal(proposal, secrets: list) -> list:
    """check_text over every string in the proposal, without repeats."""
    found = []
    for text in _strings(proposal, []):
        for problem in check_text(text, secrets):
            if problem not in found:
                found.append(problem)
    return found


def redact(text: str, secrets: list) -> str:
    """`text` with every canary and secret value replaced by [removed]."""
    out = CANARY.sub("[removed]", text)
    for value in sorted(secrets, key=len, reverse=True):
        out = out.replace(value, "[removed]")
    return out
