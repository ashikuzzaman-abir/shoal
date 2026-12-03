import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { recordTo, readRecording, replay, sanitise, trimInit } from './replay.ts';
import type { WireMessage } from './types.ts';

const good = new URL('../../../fixtures/recorded/ch17/', import.meta.url);
const file = (name: string) => fileURLToPath(new URL(name, good));

describe('replay', () => {
  it('reads a recording: a system message first, a result last', () => {
    const messages = readRecording(file('explain-ok.jsonl'));
    expect(messages[0]?.type).toBe('system');
    expect(messages.at(-1)?.type).toBe('result');
  });

  it('streams the same messages in the same order', async () => {
    const seen: WireMessage[] = [];
    for await (const m of replay(file('explain-ok.jsonl'))) {
      seen.push(m);
    }
    expect(seen).toEqual(readRecording(file('explain-ok.jsonl')));
  });

  it('names the line of a line that is not JSON', () => {
    const dir = mkdtempSync(join(tmpdir(), 'shoal-replay-'));
    try {
      const path = join(dir, 'bad.jsonl');
      writeFileSync(path, '{"type":"system"}\n\nnot json\n');
      expect(() => readRecording(path)).toThrow(/line 3: not JSON/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('replaces the checkout folder with <repo>, in both slash styles', () => {
    const root = 'C:\\work\\shoal';
    const line = JSON.stringify({ a: `${root}\\app`, b: 'C:/work/shoal/app' });
    const clean = sanitise(line, root);
    expect(clean).not.toContain('work');
    expect(clean.match(/<repo>/g)).toHaveLength(2);
  });

  it('records a stream to a file while passing it on', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'shoal-replay-'));
    try {
      const out = join(dir, 'out.jsonl');
      const messages = readRecording(file('explain-max-turns.jsonl'));
      async function* source() {
        yield* messages;
      }
      let count = 0;
      for await (const m of recordTo(source(), out, '/nowhere')) {
        if (m) count += 1;
      }
      expect(count).toBe(messages.length);
      expect(readFileSync(out, 'utf8').trim().split('\n')).toHaveLength(count);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('keeps only the identifying fields of an init message', () => {
    const init = {
      type: 'system' as const,
      subtype: 'init',
      session_id: 's',
      model: 'm',
      slash_commands: ['one', 'two'],
      plugins: [{ path: 'C:/somewhere' }],
    };
    expect(trimInit(init)).toEqual({
      type: 'system',
      subtype: 'init',
      session_id: 's',
      model: 'm',
    });
    const other = { type: 'system' as const, subtype: 'status', session_id: 's' };
    expect(trimInit(other)).toBe(other);
  });
});
