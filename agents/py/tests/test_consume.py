import asyncio
import unittest

from shoal_agents.config import repo_root
from shoal_agents.consume import consume
from shoal_agents.guards import read_only_guard
from shoal_agents.replay import read_recording, replay
from shoal_agents.scripted import run_scripted
from shoal_agents.tools import read_only_tools

RECORDED = repo_root() / "fixtures" / "recorded" / "ch17"


async def stream(messages):
    for message in messages:
        yield message


def run(messages, issue_id=12, on_abort=None):
    return asyncio.run(consume(stream(messages), issue_id, on_abort))


class ConsumeTests(unittest.TestCase):
    def test_returns_the_structured_answer_and_the_recorded_cost(self):
        messages = read_recording(RECORDED / "explain-ok.jsonl")
        last = messages[-1]
        result = run(messages)
        self.assertEqual(result["status"], "ok")
        self.assertEqual(result["issue_id"], 12)
        self.assertTrue(result["likely_files"])
        self.assertEqual(result["cost"]["usd"], last["total_cost_usd"])
        self.assertEqual(result["cost"]["turns"], last["num_turns"])
        self.assertEqual(
            result["cost"]["output_tokens"], last["usage"]["output_tokens"]
        )

    def test_incomplete_when_the_turn_cap_cut_the_run_short(self):
        result = run(read_recording(RECORDED / "explain-max-turns.jsonl"))
        self.assertEqual(result["status"], "incomplete")
        self.assertEqual(result["likely_files"], [])
        self.assertEqual(result["summary"], "")
        self.assertIn("error_max_turns", result["reason"])
        self.assertEqual(result["cost"]["turns"], 3)

    def test_never_makes_an_answer_up_from_the_result_text(self):
        messages = read_recording(RECORDED / "explain-ok.jsonl")
        messages[-1]["result"] = "The answer is in app/src/web/pages.ts"
        del messages[-1]["structured_output"]
        result = run(messages)
        self.assertEqual(result["status"], "incomplete")
        self.assertEqual(result["likely_files"], [])

    def test_incomplete_for_a_stream_with_no_result_message(self):
        result = run(read_recording(RECORDED / "explain-ok.jsonl")[:3])
        self.assertEqual(result["status"], "incomplete")
        self.assertIsNone(result["cost"]["usd"])

    def test_aborts_after_three_tool_errors_in_a_row(self):
        calls = []
        read = []
        messages = read_recording(RECORDED / "explain-tool-errors.jsonl")

        async def counted():
            for message in messages:
                read.append(message)
                yield message

        result = asyncio.run(consume(counted(), 12, lambda: calls.append(1)))
        self.assertEqual(result["status"], "aborted")
        self.assertEqual(len(calls), 1)
        self.assertLess(len(read), len(messages))
        self.assertEqual(result["cost"]["turns"], 3)

    def test_replay_works_as_the_stream(self):
        result = asyncio.run(consume(replay(RECORDED / "explain-ok.jsonl"), 12))
        self.assertEqual(result["status"], "ok")

    def test_the_messages_of_one_response_count_once_by_their_id(self):
        def said(message_id, read, written):
            message = {
                "role": "assistant",
                "content": [],
                "usage": {"input_tokens": read, "output_tokens": written},
            }
            if message_id is not None:
                message["id"] = message_id
            return {"type": "assistant", "message": message, "session_id": "s"}

        ended = run([said("m1", 100, 5), said("m1", 100, 20), said("m2", 100, 7)])
        self.assertEqual(ended["status"], "incomplete")
        self.assertEqual(
            ended["cost"],
            {"usd": None, "input_tokens": 200, "output_tokens": 27, "turns": 2},
        )
        unnamed = run([said(None, 100, 5), said(None, 100, 5)])
        self.assertEqual(unnamed["cost"]["turns"], 2)
        self.assertEqual(unnamed["cost"]["input_tokens"], 200)

    def test_a_success_between_the_errors_resets_the_count(self):
        root = repo_root()
        bad = {"tool": "Read", "input": {"file_path": "no/such.ts"}}
        good = {"tool": "Read", "input": {"file_path": "README.md"}}
        trace = run_scripted(
            [bad, bad, good, bad, bad],
            read_only_guard(root),
            read_only_tools(root),
            "scripted",
            max_turns=5,
        )
        self.assertEqual(run(trace, 1)["status"], "incomplete")


if __name__ == "__main__":
    unittest.main()
