"""Reproduction, cut down to a plan. The agent never writes a command: a
request names one template from a fixed list of read-only commands and
fills in its few arguments, which are checked against a pattern. Anything
else is refused. The command runs only inside the devcontainer
(SHOAL_DEVCONTAINER=1); anywhere else the plan is recorded as skipped.
Nothing is run through a shell."""

from __future__ import annotations

import os
import re
import subprocess

from .shoalcli import resolve_argv

_WORD = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.-]{0,30}$")
_FIND_WORD = re.compile(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,30}")
MAX_WORDS = 6

# template -> (argument names, argv with {name} slots)
TEMPLATES = {
    "show-issue": (("id",), ["shoal", "show", "{id}", "--json"]),
    "search-title": (
        ("words",),
        [
            "shoal",
            "search",
            "{words}",
            "--status",
            "open",
            "--limit",
            "5",
            "--json",
        ],
    ),
    "list-open": (
        (),
        ["shoal", "list", "--status", "open", "--limit", "20", "--json"],
    ),
    "stale-report": (
        ("days",),
        [
            "python",
            "-m",
            "shoal_worker",
            "stale-report",
            "--json",
            "--days",
            "{days}",
        ],
    ),
}


def _whole(value, low, high) -> bool:
    return type(value) is int and low <= value <= high


def _argument_problem(name, value):
    if name == "id" and not _whole(value, 1, 1_000_000):
        return "id must be a whole number from 1 to 1000000"
    if name == "days" and not _whole(value, 1, 365):
        return "days must be a whole number from 1 to 365"
    if name == "words":
        ok = (
            isinstance(value, list)
            and 1 <= len(value) <= MAX_WORDS
            and all(isinstance(w, str) and _WORD.fullmatch(w) for w in value)
        )
        if not ok:
            return "words must be 1 to 6 plain words of letters, digits, . _ -"
    return None


def _refused(reason: str) -> dict:
    return {"template": None, "argv": [], "status": "refused", "reason": reason}


def plan_reproduction(request, env=None) -> dict:
    """{template, argv, status, reason}; status is planned, skipped or
    refused. The argv is symbolic (`shoal ...`, `python ...`)."""
    env = os.environ if env is None else env
    if not isinstance(request, dict) or set(request) != {"template", "args"}:
        return _refused("a request is {template, args}")
    name = request["template"]
    if not isinstance(name, str) or name not in TEMPLATES:
        return _refused("that template is not on the list")
    names, argv = TEMPLATES[name]
    args = request["args"]
    if not isinstance(args, dict) or set(args) != set(names):
        return _refused(f"{name} takes exactly: {', '.join(names) or 'nothing'}")
    for key in names:
        problem = _argument_problem(key, args[key])
        if problem:
            return _refused(problem)
    out = []
    for word in argv:
        if word == "{words}":
            out.extend(args["words"])
        elif word.startswith("{") and word.endswith("}"):
            out.append(str(args[word[1:-1]]))
        else:
            out.append(word)
    plan = {"template": name, "argv": out, "status": "planned", "reason": ""}
    if env.get("SHOAL_DEVCONTAINER") != "1":
        plan["status"] = "skipped"
        plan["reason"] = "not inside the devcontainer"
    return plan


def request_for_issue(issue_id: int, title=None) -> dict:
    """The one request shoal-triage makes: a search on the title's words
    when it has usable ones, otherwise the issue itself."""
    words = [w for w in _FIND_WORD.findall(title or "") if len(w) >= 3]
    if words:
        return {"template": "search-title", "args": {"words": words[:MAX_WORDS]}}
    return {"template": "show-issue", "args": {"id": issue_id}}


def plan_for_issue(issue_id: int, title=None, env=None) -> dict:
    return plan_reproduction(request_for_issue(issue_id, title), env)


def _subprocess_runner(argv, cwd):
    run = subprocess.run(
        argv, cwd=cwd, capture_output=True, text=True, timeout=60, shell=False
    )
    return run.returncode


def run_plan(plan: dict, root, runner=None) -> dict:
    """Runs a planned command and returns {ran, exit_code}. A plan that is
    skipped or refused is not run. `runner(argv, cwd)` returns an exit
    code; the default starts the process without a shell."""
    if plan.get("status") != "planned":
        return {"ran": False, "exit_code": None}
    runner = runner or _subprocess_runner
    code = runner(resolve_argv(root, plan["argv"]), str(root))
    return {"ran": True, "exit_code": code}
