# Recordings for Chapter 21

Six results of the agent step (`issue-1.json` to `issue-6.json`) and one fix
draft (`fix-3.diff`), all made on 2026-12-04 with `claude-haiku-5-5` through
the local budget proxy. `manifest.json` says how, and what each file cost.
They answer the six issues in `fixtures/triage/service-issues.json`, created
in that order in an empty database, so the issue ids are 1 to 6.

`work --once --replay fixtures/recorded/ch21` reads them. A recording is
what a live run returned, not what a person approved: issue 5 is a real
run in which Chapter 19's scrub layer stopped the proposal, and the comment
on issue 2 contains a claim that is not in the issue it points at. Neither
was edited. Read `manifest.json` before you quote any of it.

To make your own, run the Python twin live (`work --once` without
`--replay`, `--record DIR`, a key or the budget proxy, `python -m pip install
./agents/py[live]`). The checkpoint never does.
