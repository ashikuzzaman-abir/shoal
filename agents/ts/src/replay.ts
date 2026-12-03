// Reads recordings (fixtures/recorded/ch17/*.jsonl: one wire message per
// line) and writes them. No SDK import.
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import type { WireMessage } from './types.ts';

export function readRecording(path: string): WireMessage[] {
  const out: WireMessage[] = [];
  const lines = readFileSync(path, 'utf8').split(/\r?\n/);
  lines.forEach((line, i) => {
    if (line.trim() === '') return;
    try {
      out.push(JSON.parse(line) as WireMessage);
    } catch {
      throw new Error(`${path}, line ${i + 1}: not JSON`);
    }
  });
  return out;
}

// The same messages as a stream, the way live.ts gives them.
export async function* replay(path: string): AsyncGenerator<WireMessage> {
  for (const message of readRecording(path)) yield message;
}

// Absolute paths of this machine never go into a recording: the checkout
// folder becomes <repo>, written with forward slashes.
export function sanitise(line: string, root: string): string {
  const forward = root.replace(/\\/g, '/').replace(/\/+$/, '');
  const escaped = forward.replace(/\//g, '\\\\');
  return line.split(escaped).join('<repo>').split(forward).join('<repo>');
}

// The SDK's init message lists the machine's skills, commands and plugins.
// A recording keeps only the fields that identify the run.
const INIT_KEYS = [
  'type',
  'subtype',
  'cwd',
  'session_id',
  'tools',
  'model',
  'permissionMode',
  'claude_code_version',
  'uuid',
];

export function trimInit(message: WireMessage): WireMessage {
  if (message.type !== 'system' || message.subtype !== 'init') return message;
  const kept = INIT_KEYS.filter((k) => k in message).map((k) => [k, message[k]]);
  return Object.fromEntries(kept) as WireMessage;
}

// Passes a stream through and writes each message to `file` (--record).
export async function* recordTo(
  stream: AsyncIterable<WireMessage>,
  file: string,
  root: string,
): AsyncGenerator<WireMessage> {
  writeFileSync(file, '');
  for await (const message of stream) {
    appendFileSync(file, `${sanitise(JSON.stringify(message), root)}\n`);
    yield message;
  }
}
