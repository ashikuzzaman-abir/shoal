# consume counts each model response once, by its message id (the fix of
# ch17-end-v2). A file of its own, not an edit of test_consume.py, so the
# checkpoints that guard the tests of their start tag still pass.
import asyncio
import unittest

from shoal_agents.consume import consume


async def stream(messages):
    for message in messages:
        yield message


def run(messages, issue_id=12):
    return asyncio.run(consume(stream(messages), issue_id, None))


def said(message_id, read, written):
    message = {
        "role": "assistant",
        "content": [],
        "usage": {"input_tokens": read, "output_tokens": written},
    }
    if message_id is not None:
        message["id"] = message_id
    return {"type": "assistant", "message": message, "session_id": "s"}


class ConsumeIdTests(unittest.TestCase):
    def test_the_messages_of_one_response_count_once_by_their_id(self):
        ended = run([said("m1", 100, 5), said("m1", 100, 20), said("m2", 100, 7)])
        self.assertEqual(ended["status"], "incomplete")
        self.assertEqual(
            ended["cost"],
            {"usd": None, "input_tokens": 200, "output_tokens": 27, "turns": 2},
        )
        unnamed = run([said(None, 100, 5), said(None, 100, 5)])
        self.assertEqual(unnamed["cost"]["turns"], 2)
        self.assertEqual(unnamed["cost"]["input_tokens"], 200)


if __name__ == "__main__":
    unittest.main()
