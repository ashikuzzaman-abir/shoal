import asyncio
import json
import tempfile
import unittest
from pathlib import Path

from shoal_agents.config import repo_root
from shoal_agents.replay import (
    read_recording,
    record_to,
    replay,
    sanitise,
    trim_init,
)

RECORDED = repo_root() / "fixtures" / "recorded" / "ch17"


class ReplayTests(unittest.TestCase):
    def test_reads_a_recording_system_first_result_last(self):
        messages = read_recording(RECORDED / "explain-ok.jsonl")
        self.assertEqual(messages[0]["type"], "system")
        self.assertEqual(messages[-1]["type"], "result")

    def test_streams_the_same_messages(self):
        async def collect():
            return [m async for m in replay(RECORDED / "explain-ok.jsonl")]

        self.assertEqual(
            asyncio.run(collect()), read_recording(RECORDED / "explain-ok.jsonl")
        )

    def test_names_the_line_that_is_not_json(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "bad.jsonl"
            path.write_text('{"type": "system"}\n\nnot json\n')
            with self.assertRaisesRegex(ValueError, "line 3: not JSON"):
                read_recording(path)

    def test_replaces_the_checkout_folder_with_repo(self):
        root = "C:\\work\\shoal"
        line = json.dumps({"a": root + "\\app", "b": "C:/work/shoal/app"})
        clean = sanitise(line, root)
        self.assertNotIn("work", clean)
        self.assertEqual(clean.count("<repo>"), 2)

    def test_records_a_stream_while_passing_it_on(self):
        messages = read_recording(RECORDED / "explain-max-turns.jsonl")

        async def source():
            for message in messages:
                yield message

        async def run(out):
            return [m async for m in record_to(source(), out, "/nowhere")]

        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / "out.jsonl"
            self.assertEqual(len(asyncio.run(run(out))), len(messages))
            self.assertEqual(
                len(out.read_text().strip().split("\n")), len(messages)
            )

    def test_keeps_only_the_identifying_fields_of_an_init_message(self):
        init = {"type": "system", "subtype": "init", "model": "m", "plugins": [1]}
        self.assertEqual(
            trim_init(init), {"type": "system", "subtype": "init", "model": "m"}
        )
        other = {"type": "system", "subtype": "status"}
        self.assertIs(trim_init(other), other)


if __name__ == "__main__":
    unittest.main()
