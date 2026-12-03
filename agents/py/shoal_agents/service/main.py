"""shoal-triage-service, the command line of docs/specs/triage-service.md.

Provided: `config` (paths, limits, the settings file, the clock helpers) and
`__main__`. You write this file and whatever it needs (the spec suggests
`store`, `verify`, `agent`, `bundle` and `server`)."""

from __future__ import annotations

import sys


def main(argv) -> int:
    sys.stderr.write(
        "shoal-triage-service: not built yet: see docs/specs/triage-service.md\n"
    )
    return 2
