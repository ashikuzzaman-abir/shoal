"""Shared test support. Nothing here touches the real home folder."""
import contextlib
import datetime as dt
import io
import os
import sys
import tempfile
import unittest
from unittest import mock

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
if ROOT not in sys.path:
    sys.path.insert(0, ROOT)

from leverage_log import cli, store  # noqa: E402

FIXED_NOW = dt.datetime(2026, 11, 29, 10, 0, 0, tzinfo=dt.timezone.utc)


class FakeStdin(io.StringIO):
    """Standard input stand-in that can pretend to be a terminal."""

    def __init__(self, text="", tty=False):
        super().__init__(text)
        self._tty = tty

    def isatty(self):
        return self._tty


class CliTestCase(unittest.TestCase):
    """Runs commands in-process against a throwaway LEVERAGE_DIR."""

    detected_repo = None  # what repo detection reports

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.dir = tmp.name
        self.log = os.path.join(self.dir, "log.jsonl")
        env = mock.patch.dict(os.environ, {"LEVERAGE_DIR": self.dir})
        env.start()
        self.addCleanup(env.stop)
        clock = mock.patch("leverage_log.timeutil.utcnow",
                           return_value=FIXED_NOW)
        clock.start()
        self.addCleanup(clock.stop)
        detect = mock.patch("leverage_log.repo.detect_repo",
                            side_effect=lambda *a, **k: self.detected_repo)
        detect.start()
        self.addCleanup(detect.stop)

    def run_cli(self, *argv, stdin="", tty=False):
        """Return (exit code, stdout text, stderr text)."""
        out, err = io.StringIO(), io.StringIO()
        fake = FakeStdin(stdin, tty)
        with contextlib.redirect_stdout(out), \
                contextlib.redirect_stderr(err), \
                mock.patch.object(sys, "stdin", fake):
            code = cli.main(list(argv))
        return code, out.getvalue(), err.getvalue()

    def start(self, task="Write a thing", *extra, **kw):
        base = ["start", task, "--repo", kw.get("repo", "demo"),
                "--tier", kw.get("tier", "low"),
                "--mode", kw.get("mode", "hand"),
                "--estimate", str(kw.get("estimate", 20))]
        if "at" in kw:
            base += ["--at", kw["at"]]
        code, out, err = self.run_cli(*base, *extra)
        self.assertEqual(code, 0, err)
        return out.split()[1].rstrip(":")

    def stop_args(self, **over):
        answers = {
            "--perceived": "1.5", "--interventions": "0",
            "--review-min": "2", "--verification": "tests,ran",
            "--explain": "yes",
        }
        answers.update(over)
        flat = []
        for key, value in answers.items():
            flat += [key, value]
        return flat

    def raw_log(self):
        with open(self.log, "rb") as handle:
            return handle.read()

    def read_records(self):
        with contextlib.redirect_stderr(io.StringIO()):
            lines = store.Store().load()
        return [line.record for line in lines if line.record]

    def write_records(self, records):
        db = store.Store()
        for record in records:
            db.append(record)


def make_stopped(entry_id, tier="low", mode="hand", repo="demo",
                 elapsed=10.0, estimate=20, perceived=1.0,
                 interventions=0, review=1, explain=True, defects=0,
                 started="2026-11-20T09:00:00Z"):
    """A complete, stopped record for report tests."""
    record = store.new_record(entry_id, "task " + entry_id, repo, tier,
                              mode, estimate, started, "0.1.0")
    record.update({
        "stopped_at": "2026-11-20T10:00:00Z",
        "elapsed_min": elapsed,
        "perceived_speedup": perceived,
        "measured_speedup": round(estimate / elapsed, 2),
        "interventions": interventions,
        "review_min": review,
        "verification": ["tests"],
        "explain_without_looking": explain,
        "defects": [
            {"found_at": "2026-11-21T09:00:00Z", "note": "x",
             "severity": "low"}
        ] * defects,
    })
    return record
