"""Unit tests of the Python twin of the triage service. The black-box suite
(checkpoints/21/service.accept.ts) drives the command line; these test the
pieces."""

import hashlib
import hmac
import json
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path

from shoal_agents.service import agent, bundle, main, store, verify
from shoal_agents.service.config import (
    DEFAULTS,
    format_time,
    load_config,
    parse_time,
)

SECRET = "whsec_" + "ab" * 32
NOW = "2026-12-04T09:00:00.000Z"
T0 = int(parse_time(NOW).timestamp())


def header(body: bytes, t: int = T0, secret: str = SECRET) -> str:
    mac = hmac.new(secret.encode(), f"{t}.".encode() + body, hashlib.sha256)
    return f"t={t},v1={mac.hexdigest()}"


class Signatures(unittest.TestCase):
    body = b'{"id": "d-1"}'

    def check(self, signature, now=T0):
        return verify.check_signature(SECRET, signature, self.body, now, 300)

    def test_good(self):
        self.assertEqual(self.check(header(self.body)), "")

    def test_wrong_secret_and_tampered_body(self):
        self.assertEqual(
            self.check(header(self.body, secret="other")), "bad-signature"
        )
        self.assertEqual(self.check(header(b"{}")), "bad-signature")

    def test_malformed_headers_are_not_exceptions(self):
        for text in ("", "garbage", f"t={T0}", "t=x,v1=zz", "v1=00"):
            self.assertEqual(self.check(text), "bad-signature", text)

    def test_stale_either_way_and_the_edge(self):
        signature = header(self.body)
        self.assertEqual(self.check(signature, T0 + 300), "")
        self.assertEqual(self.check(signature, T0 - 300), "")
        self.assertEqual(self.check(signature, T0 + 301), "stale")
        self.assertEqual(self.check(signature, T0 - 301), "stale")

    def test_trace_ids_are_cleaned(self):
        self.assertEqual(verify.trace_of("d-1"), "d-1")
        self.assertEqual(verify.trace_of("a b\n"), "invalid")
        self.assertEqual(verify.trace_of("x" * 101), "invalid")


class Store(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.db = store.open_store(self.dir.name)

    def tearDown(self):
        self.db.close()
        self.dir.cleanup()

    def test_a_delivery_id_makes_one_job(self):
        self.assertEqual(store.add_job(self.db, "d", 1, "issue.created", NOW), 1)
        self.assertEqual(store.add_job(self.db, "d", 1, "issue.created", NOW), 0)

    def test_retry_is_due_only_when_its_time_comes(self):
        store.add_job(self.db, "d", 1, "issue.created", NOW)
        store.update_job(
            self.db,
            1,
            NOW,
            status="retry",
            next_attempt_at="2026-12-04T09:01:00.000Z",
        )
        self.assertIsNone(store.next_job(self.db, "2026-12-04T09:00:59.999Z"))
        self.assertIsNotNone(store.next_job(self.db, "2026-12-04T09:01:00.000Z"))

    def test_cost_is_per_utc_day(self):
        store.add_cost(self.db, 1, "2026-12-04T23:59:59.000Z", 0.25)
        store.add_cost(self.db, 1, "2026-12-05T00:00:00.000Z", 0.5)
        self.assertEqual(
            store.cost_today(self.db, "2026-12-04T10:00:00.000Z"), 0.25
        )
        self.assertEqual(store.cost_today(self.db, "2026-12-05T10:00:00.000Z"), 0.5)

    def test_kill_switch_round_trip(self):
        self.assertFalse(store.kill_is_on(self.db))
        store.set_kill(self.db, True)
        self.assertTrue(store.kill_is_on(self.db))
        store.set_kill(self.db, False)
        self.assertFalse(store.kill_is_on(self.db))

    def test_the_log_redacts_canaries_and_keeps_the_trace_id(self):
        store.log(self.dir.name, NOW, "d-1", "agent", note="shoal-canary-abc123")
        line = (Path(self.dir.name) / "log.jsonl").read_text("utf-8")
        self.assertNotIn("canary", line)
        self.assertEqual(json.loads(line)["trace_id"], "d-1")


class Decide(unittest.TestCase):
    def result(self, **over):
        proposal = {
            "issue_id": 1,
            "labels": ["bug"],
            "duplicate_of": None,
            "comment": "A plain comment.",
            "needs_repro": False,
        }
        base = {"status": "queued", "denials": [], "errors": [], "findings": []}
        return {**base, "proposal": proposal, **over}

    def test_clean_queued_result_may_comment(self):
        self.assertEqual(
            agent.decide(self.result(), 1), {"queue": True, "comment": True}
        )

    def test_a_denial_queues_but_does_not_comment(self):
        got = agent.decide(self.result(denials=[{"tool": "Bash"}]), 1)
        self.assertEqual(got, {"queue": True, "comment": False})

    def test_unclean_text_is_refused_whatever_the_result_says(self):
        for text in (
            "see https://x.example",
            "<b>x</b>",
            "shoal-canary-1",
            "a" * 1201,
        ):
            proposal = dict(self.result()["proposal"], comment=text)
            got = agent.decide(self.result(proposal=proposal), 1)
            self.assertEqual(got, {"queue": False, "comment": False}, text[:20])

    def test_another_issue_or_no_proposal(self):
        self.assertFalse(agent.decide(self.result(), 2)["queue"])
        self.assertFalse(agent.decide(self.result(proposal=None), 1)["queue"])
        self.assertFalse(agent.decide(self.result(status="rejected"), 1)["queue"])


class Patches(unittest.TestCase):
    cfg = dict(DEFAULTS)

    def patch(self, path):
        return f"diff --git a/{path} b/{path}\n--- a/{path}\n+++ b/{path}\n"

    def test_an_ordinary_patch_has_no_problems(self):
        self.assertEqual(
            bundle.patch_problems(self.patch("src/x.mjs"), self.cfg), []
        )

    def test_the_protected_gate_file_is_refused(self):
        protected = self.cfg["protected_paths"][0]
        problems = bundle.patch_problems(self.patch(protected), self.cfg)
        self.assertTrue(any("protected" in p for p in problems))

    def test_paths_outside_the_repository(self):
        for path in ("../x", "/etc/x", ".git/hooks/pre-commit", "a/../../x"):
            problems = bundle.patch_problems(self.patch(path), self.cfg)
            self.assertTrue(any("outside" in p for p in problems), path)

    def test_the_names_on_the_minus_and_rename_lines_count_too(self):
        protected = self.cfg["protected_paths"][0]
        sneaky = f"diff --git a/ok.txt b/ok.txt\n--- a/{protected}\n+++ b/ok.txt\n"
        self.assertTrue(bundle.patch_problems(sneaky, self.cfg))
        renamed = f"rename from {protected}\nrename to ok.txt\n"
        self.assertTrue(bundle.patch_problems(renamed, self.cfg))

    def test_size_cap(self):
        big = self.patch("x") + "#" * (self.cfg["max_patch_bytes"] + 1)
        self.assertIn("patch too large", bundle.patch_problems(big, self.cfg))


class Clock(unittest.TestCase):
    def test_times_round_trip_and_need_a_zone(self):
        self.assertEqual(format_time(parse_time(NOW)), NOW)
        self.assertEqual(parse_time("2026-12-04T15:00:00+06:00"), parse_time(NOW))
        with self.assertRaises(ValueError):
            parse_time("2026-12-04T09:00:00")
        when = datetime(2026, 12, 4, 9, 0, 0, 123000, tzinfo=timezone.utc)
        self.assertEqual(format_time(when), "2026-12-04T09:00:00.123Z")

    def test_config_defaults_and_overrides(self):
        with tempfile.TemporaryDirectory() as d:
            file = Path(d) / "c.json"
            file.write_text('{"max_attempts": 5, "unknown": 1}', "utf-8")
            config = load_config(d, file)
        self.assertEqual(config["max_attempts"], 5)
        self.assertEqual(config["daily_cap_usd"], DEFAULTS["daily_cap_usd"])
        self.assertNotIn("unknown", config)


class CommandLine(unittest.TestCase):
    def test_parse(self):
        args = main.parse(["work", "--once", "--replay", "d", "--now", NOW])
        self.assertTrue(args.once)
        self.assertEqual((args.replay, args.now), ("d", NOW))
        self.assertEqual(main.parse(["kill", "on"]).words, ["on"])

    def test_parse_refuses(self):
        for argv in ([], ["nope"], ["work", "--frob"], ["work", "--replay"]):
            self.assertIsInstance(main.parse(argv), str, argv)


if __name__ == "__main__":
    unittest.main()
