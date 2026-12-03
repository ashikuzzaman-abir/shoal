"""Names, limits and paths of shoal-triage. No SDK import, no model id."""

from __future__ import annotations

import json
from pathlib import Path

# The in-process server and its three tools. Nothing else is offered.
SERVER = "shoal"
TOOL_NAMES = ("get_issue", "find_similar", "propose_triage")


def full_name(tool: str) -> str:
    """The name the model sees: mcp__<server>__<tool>."""
    return f"mcp__{SERVER}__{tool}"


FULL_TOOL_NAMES = tuple(full_name(t) for t in TOOL_NAMES)

# Built-in Claude Code tools. The agent has none of them.
BUILTIN_TOOLS = (
    "Bash",
    "Read",
    "Write",
    "Edit",
    "Glob",
    "Grep",
    "NotebookEdit",
    "WebFetch",
    "WebSearch",
    "Task",
    "Agent",
    "TodoWrite",
)

# What a proposal may hold (agents/schemas/triage-proposal.schema.json).
MAX_LABELS = 3
MAX_COMMENT = 1200
SIMILAR_LIMIT = 5
SIMILAR_MAX = 10

# Caps on one run: turns and cost go to the SDK through the options; the
# time limit is applied by the pipeline around a live run.
MAX_TURNS = 8
MAX_BUDGET_USD = 0.10
TIME_LIMIT_S = 90

# Where proposals wait for a person, under the repository root.
TRIAGE_DIR = Path("data") / "triage"
RECORDED = "fixtures/recorded/ch19"


def load_vocabulary(root) -> list:
    """The label names of config/triage-labels.json, in file order."""
    path = Path(root) / "config" / "triage-labels.json"
    data = json.loads(path.read_text("utf-8"))
    return [entry["name"] for entry in data["labels"]]
