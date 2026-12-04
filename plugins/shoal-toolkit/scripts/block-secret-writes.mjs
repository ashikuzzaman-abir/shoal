// block-secret-writes: a PreToolUse hook for Edit, Write and NotebookEdit
// (Chapter 13, card 5). It blocks a write whose new text holds a
// key-shaped string: an Anthropic API key, a private key block, an AWS
// access key id or a GitHub token. The reason on stderr names the kind of
// key and the file, never the value. Shoal's honeytokens
// (shoal-canary-...) are fake on purpose and pass.
//
// Reads one JSON event on stdin. Exit 0 lets the write run; exit 2 blocks
// it. It fails closed: an event it cannot read is blocked. It never writes
// a file. The patterns are built from pieces so that this file does not
// itself look like it holds a key to a secret scanner.
//
// Tested on Windows 11 (Git Bash) with Node 22.18. Node
// standard library only, so it is meant to behave the same on macOS and
// Linux; it has not been run there, or in PowerShell 5.1, yet.
import { readFileSync } from 'node:fs';

const SELF = 'block-secret-writes';
const TOOLS = new Set(['Edit', 'Write', 'NotebookEdit']);

const PATTERNS = [
  [
    'an Anthropic API key',
    new RegExp(['sk', 'ant', '[A-Za-z0-9_-]{20,}'].join('-')),
  ],
  ['a private key block', new RegExp(`-{5}BEGIN [A-Z ]*${'PRIVATE'} KEY-{5}`)],
  ['an AWS access key id', new RegExp(`\\b${'AK'}IA[0-9A-Z]{16}\\b`)],
  ['a GitHub token', new RegExp(`\\bgh[pousr]_[A-Za-z0-9]{36,}\\b`)],
];

function block(message) {
  process.stderr.write(`Blocked by ${SELF}: ${message}\n`);
  process.exitCode = 2;
}

// Every piece of new text the call would write.
function newText(input) {
  if (input === null || typeof input !== 'object') return [];
  const parts = [input.content, input.new_string, input.new_source];
  if (Array.isArray(input.edits)) {
    for (const edit of input.edits) parts.push(edit?.new_string);
  }
  return parts.filter((p) => typeof p === 'string');
}

function main() {
  let event;
  try {
    event = JSON.parse(readFileSync(0, 'utf8'));
  } catch {
    block('the hook event is not valid JSON, so the write cannot be checked');
    return;
  }
  if (event === null || typeof event !== 'object' || !TOOLS.has(event.tool_name))
    return;
  const file =
    event.tool_input?.file_path ?? event.tool_input?.notebook_path ?? 'the file';
  for (const text of newText(event.tool_input)) {
    for (const [kind, pattern] of PATTERNS) {
      if (pattern.test(text)) {
        block(
          `the new text for ${file} holds what looks like ${kind}. ` +
            'Keys stay out of files in this repository: read them from the ' +
            'environment, and use a placeholder in examples.',
        );
        return;
      }
    }
  }
}

main();
