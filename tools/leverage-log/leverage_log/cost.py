"""Token and cost figures for an entry.

Two ways in:

* ``leverage cost import FILE`` reads what a headless run printed: the
  result object of ``claude -p --output-format json``, or the newline-
  delimited messages of ``--output-format stream-json``, where the last
  message whose ``type`` is ``"result"`` holds the totals.
* ``leverage stop --cost-usd X --tokens-in N --tokens-out N`` takes the
  figures a person read off Claude Code's ``/usage`` screen. Interactive
  sessions have no export file, so typing them in is the only way.

Fields read from a result message (Claude Code's documented shape):
``total_cost_usd``; ``modelUsage``, a map of model name to ``inputTokens``,
``outputTokens``, ``cacheReadInputTokens`` and ``cacheCreationInputTokens``;
and, when ``modelUsage`` is missing or empty, ``usage`` with
``input_tokens``, ``output_tokens``, ``cache_read_input_tokens`` and
``cache_creation_input_tokens``. ``modelUsage`` comes first because it
also counts subagents, which ``usage`` leaves out.

``tokens_in`` is every input token the model read: plain input plus cache
reads plus cache writes. ``tokens_out`` is output tokens. Both figures, and
the dollar figure, are Claude Code's own client-side estimates, not a bill.
"""
from __future__ import annotations

import json
import math
import re
from typing import Any, Dict, List, Optional, Tuple

SOURCE_JSON = "claude-json"
SOURCE_STREAM = "stream-json"
SOURCE_MANUAL = "manual"

SOURCE_LABELS = {
    SOURCE_JSON: "claude -p JSON result",
    SOURCE_STREAM: "last result in a stream-json file",
    SOURCE_MANUAL: "typed in",
}

_TOKENS = re.compile(r"^(\d+(?:\.\d+)?)([km]?)$")


class CostFormatError(ValueError):
    """The file is not a result Claude Code wrote."""


def _number(value: Any) -> Optional[float]:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    if not math.isfinite(value) or value < 0:
        return None
    return float(value)


def _count(value: Any) -> int:
    """A token count, or 0 when the field is absent or null."""
    number = _number(value)
    return 0 if number is None else int(number)


def _tokens(result: Dict[str, Any]) -> Tuple[Optional[int], Optional[int]]:
    models = result.get("modelUsage")
    if isinstance(models, dict) and models:
        rows = [m for m in models.values() if isinstance(m, dict)]
        tokens_in = sum(
            _count(m.get("inputTokens"))
            + _count(m.get("cacheReadInputTokens"))
            + _count(m.get("cacheCreationInputTokens"))
            for m in rows
        )
        tokens_out = sum(_count(m.get("outputTokens")) for m in rows)
        return tokens_in, tokens_out
    usage = result.get("usage")
    if isinstance(usage, dict):
        tokens_in = (
            _count(usage.get("input_tokens"))
            + _count(usage.get("cache_read_input_tokens"))
            + _count(usage.get("cache_creation_input_tokens"))
        )
        return tokens_in, _count(usage.get("output_tokens"))
    return None, None


def _is_result(value: Any) -> bool:
    return isinstance(value, dict) and value.get("type") == "result"


def _from_result(result: Dict[str, Any], source: str) -> Dict[str, Any]:
    usd = _number(result.get("total_cost_usd"))
    if usd is None:
        raise CostFormatError(
            "the result message has no total_cost_usd number"
        )
    tokens_in, tokens_out = _tokens(result)
    models = result.get("modelUsage")
    return {
        "tokens_in": tokens_in,
        "tokens_out": tokens_out,
        "usd": round(usd, 6),
        "source": source,
        "session_id": result.get("session_id"),
        "subtype": result.get("subtype"),
        "models": sorted(models) if isinstance(models, dict) else [],
    }


def read_result(text: str) -> Dict[str, Any]:
    """The cost figures in a claude -p JSON result or a stream-json file.

    Returns a dict with tokens_in, tokens_out (int or None), usd, source,
    and, for messages only, session_id, subtype and models. Raises
    CostFormatError when no result message with a cost is found.
    """
    stripped = text.strip()
    if not stripped:
        raise CostFormatError("the file is empty")
    try:
        whole = json.loads(stripped)
    except ValueError:
        whole = None
    else:
        if _is_result(whole):
            return _from_result(whole, SOURCE_JSON)
        if isinstance(whole, list):
            found = [m for m in whole if _is_result(m)]
            if found:
                return _from_result(found[-1], SOURCE_JSON)
            raise CostFormatError("the JSON list holds no result message")
        if isinstance(whole, dict):
            raise CostFormatError(
                "the JSON object is not a result message (its type is %r)"
                % (whole.get("type"),)
            )

    last: Optional[Dict[str, Any]] = None
    read = 0
    for line in stripped.splitlines():
        line = line.strip()
        if not line:
            continue
        try:
            value = json.loads(line)
        except ValueError:
            continue  # a run cut short can leave half a line at the end
        read += 1
        if _is_result(value):
            last = value
    if last is not None:
        return _from_result(last, SOURCE_STREAM)
    if read == 0:
        raise CostFormatError("the file is not JSON or stream-json")
    raise CostFormatError(
        "no result message among %d lines (a run that was stopped early "
        "ends without one)" % read
    )


def parse_usd(text: str) -> float:
    """A dollar figure as typed: 0.55, $0.55."""
    raw = text.strip().lstrip("$").strip()
    try:
        value = float(raw)
    except ValueError:
        raise ValueError("expected a cost in dollars, for example 0.55")
    if not math.isfinite(value) or value < 0:
        raise ValueError("expected a cost of 0 or more, for example 0.55")
    return round(value, 6)


def parse_tokens(text: str) -> int:
    """A token count as /usage shows it: 1234, 12,345, 1.2k, 940.0k, 1.5m."""
    raw = text.strip().lower().replace(",", "").replace("_", "")
    match = _TOKENS.match(raw)
    if not match:
        raise ValueError(
            "expected a token count such as 12345, 1.2k or 1.5m"
        )
    number = float(match.group(1))
    scale = {"": 1, "k": 1000, "m": 1000000}[match.group(2)]
    return int(round(number * scale))


def make_cost(tokens_in: Optional[int], tokens_out: Optional[int],
              usd: float, source: str, imported_at: str) -> Dict[str, Any]:
    """The record's cost object. Key order is the order written."""
    return {
        "tokens_in": tokens_in,
        "tokens_out": tokens_out,
        "usd": usd,
        "source": source,
        "imported_at": imported_at,
    }


def describe(cost: Dict[str, Any]) -> str:
    """One line for the terminal, such as $0.42, 51200 tokens in, 900 out."""
    parts: List[str] = ["$%s" % _money(cost.get("usd"))]
    if cost.get("tokens_in") is not None:
        parts.append("%d tokens in" % cost["tokens_in"])
    if cost.get("tokens_out") is not None:
        parts.append("%d out" % cost["tokens_out"])
    return ", ".join(parts)


def _money(value: Any) -> str:
    number = _number(value)
    if number is None:
        return "?"
    text = "%.4f" % number
    whole, _, frac = text.partition(".")
    frac = frac.rstrip("0")
    return whole + "." + frac.ljust(2, "0")
