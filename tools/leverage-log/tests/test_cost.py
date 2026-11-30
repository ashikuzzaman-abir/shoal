"""leverage cost import, and the cost flags of leverage stop.

The inputs are constructed here, in the shape Claude Code documents for
the result message of claude -p (--output-format json and stream-json).
They are written for these tests, not captured from a run.
"""
import codecs
import contextlib
import io
import json
import os
import unittest
from unittest import mock

try:
    from .helpers import CliTestCase
except ImportError:  # discovered with tests/ itself as the start folder
    from helpers import CliTestCase

from leverage_log import cli, cost

KEY_ORDER = ["tokens_in", "tokens_out", "usd", "source", "imported_at"]


def result_message(**over):
    message = {
        "type": "result",
        "subtype": "success",
        "is_error": False,
        "duration_ms": 41200,
        "duration_api_ms": 38800,
        "num_turns": 6,
        "result": "Done.",
        "session_id": "0f8e5c2a-test-only",
        "total_cost_usd": 0.0812,
        "usage": {
            "input_tokens": 1200,
            "cache_creation_input_tokens": 9000,
            "cache_read_input_tokens": 41000,
            "output_tokens": 1900,
        },
        "modelUsage": {
            "claude-haiku-5-5": {
                "inputTokens": 1500,
                "outputTokens": 2100,
                "cacheReadInputTokens": 42000,
                "cacheCreationInputTokens": 9500,
                "webSearchRequests": 0,
                "costUSD": 0.0812,
            },
        },
        "permission_denials": [],
    }
    message.update(over)
    return message


def stream(*messages):
    return "\n".join(json.dumps(m) for m in messages) + "\n"


SYSTEM = {"type": "system", "subtype": "init", "session_id": "s"}
ASSISTANT = {"type": "assistant", "message": {"id": "m1", "content": []}}


class ReadResultTests(unittest.TestCase):
    def test_reads_a_json_result_and_sums_model_usage(self):
        found = cost.read_result(json.dumps(result_message()))
        self.assertEqual(found["source"], "claude-json")
        self.assertEqual(found["usd"], 0.0812)
        self.assertEqual(found["tokens_in"], 1500 + 42000 + 9500)
        self.assertEqual(found["tokens_out"], 2100)
        self.assertEqual(found["session_id"], "0f8e5c2a-test-only")
        self.assertEqual(found["models"], ["claude-haiku-5-5"])

    def test_adds_up_several_models(self):
        message = result_message(modelUsage={
            "claude-haiku-5-5": {"inputTokens": 10, "outputTokens": 1,
                                 "cacheReadInputTokens": 5,
                                 "cacheCreationInputTokens": 0},
            "claude-sonnet-5-5": {"inputTokens": 20, "outputTokens": 2,
                                  "cacheReadInputTokens": 0,
                                  "cacheCreationInputTokens": 7},
        })
        found = cost.read_result(json.dumps(message))
        self.assertEqual(found["tokens_in"], 42)
        self.assertEqual(found["tokens_out"], 3)

    def test_falls_back_to_usage_without_model_usage(self):
        message = result_message()
        del message["modelUsage"]
        found = cost.read_result(json.dumps(message))
        self.assertEqual(found["tokens_in"], 1200 + 9000 + 41000)
        self.assertEqual(found["tokens_out"], 1900)

    def test_null_cache_fields_count_as_zero(self):
        message = result_message(modelUsage={}, usage={
            "input_tokens": 30, "output_tokens": 4,
            "cache_creation_input_tokens": None,
            "cache_read_input_tokens": None,
        })
        found = cost.read_result(json.dumps(message))
        self.assertEqual((found["tokens_in"], found["tokens_out"]), (30, 4))

    def test_tokens_are_unknown_without_usage(self):
        message = {"type": "result", "total_cost_usd": 0.5}
        found = cost.read_result(json.dumps(message))
        self.assertIsNone(found["tokens_in"])
        self.assertIsNone(found["tokens_out"])

    def test_takes_the_last_result_line_of_a_stream(self):
        text = stream(SYSTEM, ASSISTANT,
                      result_message(total_cost_usd=0.01),
                      ASSISTANT,
                      result_message(total_cost_usd=0.03))
        found = cost.read_result(text)
        self.assertEqual(found["source"], "stream-json")
        self.assertEqual(found["usd"], 0.03)

    def test_a_stream_may_end_in_half_a_line(self):
        text = stream(SYSTEM, result_message(total_cost_usd=0.02)) + '{"ty'
        self.assertEqual(cost.read_result(text)["usd"], 0.02)

    def test_a_stream_without_a_result_is_refused(self):
        with self.assertRaises(cost.CostFormatError) as caught:
            cost.read_result(stream(SYSTEM, ASSISTANT))
        self.assertIn("no result message among 2 lines", str(caught.exception))

    def test_a_json_list_of_messages_uses_its_last_result(self):
        text = json.dumps([SYSTEM, result_message(total_cost_usd=0.04)])
        self.assertEqual(cost.read_result(text)["usd"], 0.04)

    def test_an_object_that_is_not_a_result_is_refused(self):
        with self.assertRaises(cost.CostFormatError) as caught:
            cost.read_result(json.dumps(SYSTEM))
        self.assertIn("'system'", str(caught.exception))

    def test_a_result_without_a_cost_is_refused(self):
        for bad in (None, "0.5", True, -1):
            message = result_message(total_cost_usd=bad)
            with self.assertRaises(cost.CostFormatError, msg=repr(bad)):
                cost.read_result(json.dumps(message))

    def test_empty_and_plain_text_are_refused(self):
        for text in ("", "   \n", "Done, all tests pass.\n"):
            with self.assertRaises(cost.CostFormatError, msg=repr(text)):
                cost.read_result(text)

    def test_an_error_result_still_carries_its_cost(self):
        message = result_message(subtype="error_max_turns", is_error=True)
        found = cost.read_result(json.dumps(message))
        self.assertEqual(found["subtype"], "error_max_turns")
        self.assertEqual(found["usd"], 0.0812)


class ParseTests(unittest.TestCase):
    def test_token_counts_as_usage_prints_them(self):
        cases = {"12345": 12345, "12,345": 12345, "1.2k": 1200,
                 "940.0k": 940000, "1.5m": 1500000, "0": 0, "5.3K": 5300}
        for text, expected in cases.items():
            self.assertEqual(cost.parse_tokens(text), expected, text)

    def test_bad_token_counts(self):
        for text in ("", "-5", "1.2g", "lots", "1e5", "k"):
            with self.assertRaises(ValueError, msg=text):
                cost.parse_tokens(text)

    def test_dollars(self):
        self.assertEqual(cost.parse_usd("0.55"), 0.55)
        self.assertEqual(cost.parse_usd("$1.20"), 1.2)
        self.assertEqual(cost.parse_usd("0"), 0.0)
        for text in ("", "-1", "abc", "nan", "inf"):
            with self.assertRaises(ValueError, msg=text):
                cost.parse_usd(text)

    def test_describe(self):
        line = cost.describe(cost.make_cost(51200, 1900, 0.0812, "manual",
                                            "2026-11-29T10:00:00Z"))
        self.assertEqual(line, "$0.0812, 51200 tokens in, 1900 out")
        self.assertEqual(
            cost.describe(cost.make_cost(None, None, 0.5, "manual", "x")),
            "$0.50",
        )


class CostImportTests(CliTestCase):
    detected_repo = "demo"

    def write(self, name, text):
        path = os.path.join(self.dir, name)
        with open(path, "w", encoding="utf-8", newline="\n") as handle:
            handle.write(text)
        return path

    def stopped(self, task="Write a thing", at="2026-11-29T09:00:00Z",
                stop_at="2026-11-29T09:30:00Z", repo="demo"):
        entry = self.start(task, at=at, repo=repo)
        code, _, err = self.run_cli("stop", entry, "--at", stop_at,
                                    *self.stop_args())
        self.assertEqual(code, 0, err)
        return entry

    def test_fills_the_last_stopped_entry_of_the_repo(self):
        first = self.stopped("first", stop_at="2026-11-29T09:30:00Z")
        second = self.stopped("second", at="2026-11-29T09:40:00Z",
                              stop_at="2026-11-29T09:50:00Z")
        path = self.write("result.json", json.dumps(result_message()))
        code, out, err = self.run_cli("cost", "import", path)
        self.assertEqual(code, 0, err)
        self.assertEqual(
            out,
            "Imported cost for %s: $0.0812, 53000 tokens in, 2100 out "
            "(claude -p JSON result, session 0f8e5c2a-test-only).\n" % second,
        )
        by_id = {r["id"]: r for r in self.read_records()}
        self.assertIsNone(by_id[first]["cost"])
        record = by_id[second]
        self.assertEqual(list(record["cost"]), KEY_ORDER)
        self.assertEqual(record["cost"], {
            "tokens_in": 53000, "tokens_out": 2100, "usd": 0.0812,
            "source": "claude-json", "imported_at": "2026-11-29T10:00:00Z",
        })

    def test_other_repos_are_left_alone(self):
        mine = self.stopped("mine", stop_at="2026-11-29T09:30:00Z")
        self.stopped("theirs", at="2026-11-29T09:31:00Z",
                     stop_at="2026-11-29T09:45:00Z", repo="other")
        path = self.write("r.json", json.dumps(result_message()))
        code, _, err = self.run_cli("cost", "import", path)
        self.assertEqual(code, 0, err)
        by_id = {r["id"]: r for r in self.read_records()}
        self.assertIsNotNone(by_id[mine]["cost"])

    def test_id_prefix_and_stream_json(self):
        entry = self.stopped()
        self.stopped("later", at="2026-11-29T09:40:00Z",
                     stop_at="2026-11-29T09:50:00Z")
        path = self.write("run.jsonl", stream(SYSTEM, result_message()))
        code, out, err = self.run_cli("cost", "import", path, "--id",
                                      entry[:4])
        self.assertEqual(code, 0, err)
        self.assertIn("last result in a stream-json file", out)
        record = [r for r in self.read_records() if r["id"] == entry][0]
        self.assertEqual(record["cost"]["source"], "stream-json")

    def test_reads_standard_input(self):
        entry = self.stopped()
        code, _, err = self.run_cli(
            "cost", "import", "-", stdin=json.dumps(result_message())
        )
        self.assertEqual(code, 0, err)
        record = [r for r in self.read_records() if r["id"] == entry][0]
        self.assertEqual(record["cost"]["usd"], 0.0812)

    def test_reads_a_file_with_a_byte_order_mark(self):
        self.stopped()
        path = os.path.join(self.dir, "bom.json")
        with open(path, "w", encoding="utf-8-sig") as handle:
            handle.write(json.dumps(result_message()))
        code, _, err = self.run_cli("cost", "import", path)
        self.assertEqual(code, 0, err)

    def test_reads_a_utf16_file_as_powershell_writes_it(self):
        entry = self.stopped()
        path = os.path.join(self.dir, "ps.json")
        with open(path, "w", encoding="utf-16") as handle:
            handle.write(json.dumps(result_message()))
        code, _, err = self.run_cli("cost", "import", path)
        self.assertEqual(code, 0, err)
        record = [r for r in self.read_records() if r["id"] == entry][0]
        self.assertEqual(record["cost"]["usd"], 0.0812)

    def test_refuses_a_file_in_another_encoding(self):
        self.stopped()
        path = os.path.join(self.dir, "latin.json")
        with open(path, "wb") as handle:
            handle.write('{"type": "result", "result": "caf\u00e9"}'
                         .encode("cp1252"))
        code, out, err = self.run_cli("cost", "import", path)
        self.assertEqual(code, 1)
        self.assertEqual(out, "")
        self.assertIn("is not UTF-8 or UTF-16 text", err)

    def test_reads_standard_input_with_a_byte_order_mark(self):
        entry = self.stopped()
        code, _, err = self.run_cli(
            "cost", "import", "-",
            stdin="\ufeff" + json.dumps(result_message()),
        )
        self.assertEqual(code, 0, err)
        record = [r for r in self.read_records() if r["id"] == entry][0]
        self.assertEqual(record["cost"]["usd"], 0.0812)

    def test_reads_piped_bytes_with_a_byte_order_mark(self):
        entry = self.stopped()
        piped = io.TextIOWrapper(io.BytesIO(
            codecs.BOM_UTF8 + json.dumps(result_message()).encode("utf-8")
        ), encoding="cp1252")
        err_text = io.StringIO()
        with contextlib.redirect_stdout(io.StringIO()), \
                contextlib.redirect_stderr(err_text), \
                mock.patch("sys.stdin", piped):
            code = cli.main(["cost", "import", "-"])
        err = err_text.getvalue()
        self.assertEqual(code, 0, err)
        record = [r for r in self.read_records() if r["id"] == entry][0]
        self.assertEqual(record["cost"]["usd"], 0.0812)

    def test_refuses_to_overwrite_unless_asked(self):
        entry = self.stopped()
        path = self.write("r.json", json.dumps(result_message()))
        self.assertEqual(self.run_cli("cost", "import", path)[0], 0)
        other = self.write("r2.json",
                           json.dumps(result_message(total_cost_usd=0.5)))
        code, _, err = self.run_cli("cost", "import", other)
        self.assertEqual(code, 1)
        self.assertIn("%s already has a cost ($0.0812" % entry, err)
        code, _, err = self.run_cli("cost", "import", other, "--replace")
        self.assertEqual(code, 0, err)
        self.assertEqual(self.read_records()[0]["cost"]["usd"], 0.5)

    def test_notes_a_run_that_ended_early(self):
        self.stopped()
        path = self.write("r.json", json.dumps(
            result_message(subtype="error_max_turns", is_error=True)))
        code, out, _ = self.run_cli("cost", "import", path)
        self.assertEqual(code, 0)
        self.assertIn("Note: the run ended with error_max_turns", out)

    def test_nothing_stopped_yet(self):
        self.start("running")
        path = self.write("r.json", json.dumps(result_message()))
        code, _, err = self.run_cli("cost", "import", path)
        self.assertEqual(code, 1)
        self.assertIn("no stopped entry for demo yet", err)

    def test_outside_a_repository_needs_repo_or_id(self):
        self.detected_repo = None
        path = self.write("r.json", json.dumps(result_message()))
        code, _, err = self.run_cli("cost", "import", path)
        self.assertEqual(code, 2)
        self.assertIn("pass --repo NAME", err)

    def test_a_file_that_is_not_a_result_changes_nothing(self):
        self.stopped()
        before = self.raw_log()
        path = self.write("notes.txt", "All done.\n")
        code, _, err = self.run_cli("cost", "import", path)
        self.assertEqual(code, 1)
        self.assertIn("cannot read a cost from %s" % path, err)
        self.assertEqual(self.raw_log(), before)


class CostSetTests(CliTestCase):
    detected_repo = "demo"

    def stopped(self):
        entry = self.start(at="2026-11-29T09:00:00Z")
        code, _, err = self.run_cli("stop", entry, *self.stop_args())
        self.assertEqual(code, 0, err)
        return entry

    def test_sets_a_typed_in_cost_on_the_last_stopped_entry(self):
        entry = self.stopped()
        code, out, err = self.run_cli("cost", "set", "--usd", "0.42",
                                      "--tokens-in", "612.4k",
                                      "--tokens-out", "4.1k")
        self.assertEqual(code, 0, err)
        self.assertEqual(out, "Set cost for %s: $0.42, 612400 tokens in, "
                         "4100 out (typed in).\n" % entry)
        (record,) = self.read_records()
        self.assertEqual(list(record["cost"]), KEY_ORDER)
        self.assertEqual(record["cost"]["source"], "manual")

    def test_needs_usd_and_refuses_to_overwrite(self):
        self.stopped()
        code, _, err = self.run_cli("cost", "set", "--tokens-in", "5")
        self.assertEqual(code, 2)
        self.assertIn("--usd", err)
        self.assertEqual(self.run_cli("cost", "set", "--usd", "1")[0], 0)
        code, _, err = self.run_cli("cost", "set", "--usd", "2")
        self.assertEqual(code, 1)
        self.assertIn("--replace", err)
        code, _, _ = self.run_cli("cost", "set", "--usd", "2", "--replace")
        self.assertEqual(code, 0)
        self.assertEqual(self.read_records()[0]["cost"]["usd"], 2.0)

    def test_help(self):
        code, out, _ = self.run_cli("cost", "set", "--help")
        self.assertEqual(code, 0)
        self.assertIn("usage: leverage cost set", out)


class StopCostTests(CliTestCase):
    detected_repo = "demo"

    def test_stop_records_typed_in_figures(self):
        entry = self.start(at="2026-11-29T09:00:00Z")
        code, out, err = self.run_cli(
            "stop", entry, *self.stop_args(), "--cost-usd", "$0.55",
            "--tokens-in", "991.2k", "--tokens-out", "5.3k",
        )
        self.assertEqual(code, 0, err)
        self.assertTrue(out.endswith(
            "Stopped %s.\nCost: $0.55, 991200 tokens in, 5300 out "
            "(typed in).\n" % entry))
        (record,) = self.read_records()
        self.assertEqual(record["cost"], {
            "tokens_in": 991200, "tokens_out": 5300, "usd": 0.55,
            "source": "manual", "imported_at": "2026-11-29T10:00:00Z",
        })

    def test_cost_alone_is_enough(self):
        entry = self.start()
        code, _, err = self.run_cli("stop", entry, *self.stop_args(),
                                    "--cost-usd", "0.2")
        self.assertEqual(code, 0, err)
        (record,) = self.read_records()
        self.assertEqual(record["cost"]["usd"], 0.2)
        self.assertIsNone(record["cost"]["tokens_in"])

    def test_without_cost_flags_the_cost_stays_null(self):
        entry = self.start()
        code, out, _ = self.run_cli("stop", entry, *self.stop_args())
        self.assertEqual(code, 0)
        self.assertNotIn("Cost:", out)
        self.assertIsNone(self.read_records()[0]["cost"])

    def test_tokens_without_dollars_write_nothing(self):
        entry = self.start()
        before = self.raw_log()
        code, _, err = self.run_cli("stop", entry, *self.stop_args(),
                                    "--tokens-in", "100")
        self.assertEqual(code, 2)
        self.assertIn("go with --cost-usd", err)
        self.assertEqual(self.raw_log(), before)

    def test_bad_figures_are_usage_errors(self):
        entry = self.start()
        for flag, value in (("--cost-usd", "lots"), ("--tokens-in", "1.2g")):
            code, _, err = self.run_cli("stop", entry, *self.stop_args(),
                                        "--cost-usd", "1", flag, value)
            self.assertEqual(code, 2, (flag, err))

    def test_interactive_stop_asks_nothing_about_cost(self):
        entry = self.start()
        answers = "1.5\n0\n2\ntests\nyes\n"
        with mock.patch("leverage_log.prompts.is_interactive",
                        return_value=True):
            code, out, err = self.run_cli("stop", entry, stdin=answers,
                                          tty=True)
        self.assertEqual(code, 0, err)
        self.assertNotIn("cost", out.lower())


if __name__ == "__main__":
    unittest.main()
