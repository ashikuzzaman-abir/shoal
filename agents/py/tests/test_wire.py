import unittest
from dataclasses import dataclass, field
from typing import Any, Optional

from shoal_agents.wire import to_wire


# Stand-ins with the same class names and fields as the SDK's objects, so
# the adapter is tested without the SDK installed.
@dataclass
class TextBlock:
    text: str


@dataclass
class ToolUseBlock:
    id: str
    name: str
    input: dict


@dataclass
class ToolResultBlock:
    tool_use_id: str
    content: Any = None
    is_error: Optional[bool] = None


@dataclass
class AssistantMessage:
    content: list
    model: str
    session_id: Optional[str] = None
    usage: Optional[dict] = None
    parent_tool_use_id: Optional[str] = None


@dataclass
class UserMessage:
    content: Any
    parent_tool_use_id: Optional[str] = None


@dataclass
class SystemMessage:
    subtype: str
    data: dict = field(default_factory=dict)


@dataclass
class ResultMessage:
    subtype: str
    is_error: bool
    num_turns: int
    total_cost_usd: Optional[float]
    session_id: str
    usage: Optional[dict] = None
    structured_output: Any = None
    errors: Optional[list] = None


@dataclass
class StreamEvent:
    event: dict


class WireTests(unittest.TestCase):
    def test_system_message(self):
        wire = to_wire(
            SystemMessage("init", {"session_id": "s", "tools": ["Read"]})
        )
        self.assertEqual(wire["type"], "system")
        self.assertEqual(wire["subtype"], "init")
        self.assertEqual(wire["tools"], ["Read"])

    def test_assistant_message_with_a_tool_call(self):
        message = AssistantMessage(
            [TextBlock("hi"), ToolUseBlock("t1", "Read", {"file_path": "a"})],
            "m",
            session_id="s",
            usage={"input_tokens": 1, "output_tokens": 2},
        )
        wire = to_wire(message)
        self.assertEqual(wire["type"], "assistant")
        self.assertEqual(wire["session_id"], "s")
        self.assertEqual(wire["message"]["role"], "assistant")
        self.assertEqual(
            wire["message"]["content"],
            [
                {"type": "text", "text": "hi"},
                {
                    "type": "tool_use",
                    "id": "t1",
                    "name": "Read",
                    "input": {"file_path": "a"},
                },
            ],
        )
        self.assertEqual(wire["message"]["usage"]["output_tokens"], 2)

    def test_user_message_with_a_tool_error(self):
        wire = to_wire(UserMessage([ToolResultBlock("t1", "boom", True)]))
        block = wire["message"]["content"][0]
        self.assertEqual(block["type"], "tool_result")
        self.assertIs(block["is_error"], True)

    def test_a_successful_tool_result_has_no_is_error_key(self):
        wire = to_wire(UserMessage([ToolResultBlock("t1", "fine", False)]))
        self.assertNotIn("is_error", wire["message"]["content"][0])

    def test_result_message_keeps_what_consume_reads(self):
        wire = to_wire(
            ResultMessage(
                "success",
                False,
                4,
                0.01,
                "s",
                {"output_tokens": 3},
                {"summary": "x"},
            )
        )
        self.assertEqual(wire["type"], "result")
        self.assertEqual(wire["num_turns"], 4)
        self.assertEqual(wire["total_cost_usd"], 0.01)
        self.assertEqual(wire["structured_output"], {"summary": "x"})
        self.assertNotIn("errors", wire)

    def test_other_kinds_are_skipped(self):
        self.assertIsNone(to_wire(StreamEvent({})))


if __name__ == "__main__":
    unittest.main()
