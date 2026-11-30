"""Runs one standard-library unittest file and prints its results as JSON.

Usage (through scripts/py.mjs, which puts worker/ on PYTHONPATH):

    node scripts/py.mjs checkpoints/lib/run_unittest.py <file.py>

The last line of stdout is the marker, a space and a JSON list of
{"name": ..., "status": "passed" | "failed" | "skipped"}. Anything the
tests print comes before it. Exit code 0 when every test passed, 1 when
any failed, 2 when the file could not be loaded.
"""

from __future__ import annotations

import importlib.util
import json
import sys
import unittest
from pathlib import Path

MARKER = "SHOAL-UNITTEST-RESULTS"


class Collect(unittest.TestResult):
    def __init__(self):
        super().__init__()
        self.rows = []

    def _add(self, test, status, detail=""):
        name = test.id().split(".", 1)[-1]
        self.rows.append({"name": name, "status": status, "detail": detail})

    def addSuccess(self, test):
        super().addSuccess(test)
        self._add(test, "passed")

    def addFailure(self, test, err):
        super().addFailure(test, err)
        self._add(test, "failed", self._exc_info_to_string(err, test)[-600:])

    def addError(self, test, err):
        super().addError(test, err)
        self._add(test, "failed", self._exc_info_to_string(err, test)[-600:])

    def addSkip(self, test, reason):
        super().addSkip(test, reason)
        self._add(test, "skipped", reason)


def main(argv):
    if len(argv) != 1:
        print("usage: run_unittest.py <file.py>", file=sys.stderr)
        return 2
    path = Path(argv[0]).resolve()
    try:
        spec = importlib.util.spec_from_file_location(path.stem, path)
        module = importlib.util.module_from_spec(spec)
        sys.modules[path.stem] = module
        spec.loader.exec_module(module)
    except Exception as err:  # noqa: BLE001 - report any load failure
        print(f"could not load {path.name}: {err}", file=sys.stderr)
        return 2
    suite = unittest.defaultTestLoader.loadTestsFromModule(module)
    result = Collect()
    suite.run(result)
    sys.stdout.write(f"\n{MARKER} {json.dumps(result.rows)}\n")
    return 0 if result.wasSuccessful() else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
