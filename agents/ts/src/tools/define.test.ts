import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { bareName, defineTool, fail, handlersOf, ok, runTool } from './define.ts';

const echo = defineTool({
  name: 'echo',
  description: 'Returns its text, shouted.',
  inputSchema: z.object({ text: z.string().min(1, 'give some text') }),
  readOnly: true,
  handler: ({ text }) => ok({ shout: text.toUpperCase() }),
});
const boom = defineTool({
  name: 'boom',
  description: 'Always throws.',
  inputSchema: z.object({}),
  readOnly: false,
  handler: () => {
    throw new Error('the disk is full');
  },
});
const defs = [echo, boom];

describe('runTool', () => {
  it('runs a tool on valid input', () => {
    expect(runTool(defs, 'echo', { text: 'hi' })).toEqual({
      text: '{"shout":"HI"}',
      isError: false,
    });
  });

  it('finds a tool under the mcp__shoal__ name too', () => {
    expect(bareName('mcp__shoal__echo')).toBe('echo');
    expect(bareName('mcp__other__echo')).toBe('mcp__other__echo');
    expect(runTool(defs, 'mcp__shoal__echo', { text: 'a' }).isError).toBe(false);
  });

  it('turns a schema failure into an error that names the field and the tool', () => {
    const out = runTool(defs, 'echo', { text: '' });
    expect(out.isError).toBe(true);
    expect(out.text).toContain('text: give some text');
    expect(out.text).toContain('call echo again');
  });

  it('lists the tools for an unknown name', () => {
    const out = runTool(defs, 'nope', {});
    expect(out.isError).toBe(true);
    expect(out.text).toContain('echo, boom');
  });

  it('catches a handler that throws and says nothing was changed', () => {
    const out = runTool(defs, 'boom', {});
    expect(out).toEqual(fail('boom failed: the disk is full. Nothing was changed.'));
  });

  it('treats a missing input as an empty object', () => {
    expect(runTool(defs, 'boom', undefined).isError).toBe(true);
  });
});

describe('handlersOf', () => {
  it('serves each tool under both names', () => {
    const handlers = handlersOf(defs);
    expect(Object.keys(handlers).sort()).toEqual([
      'boom',
      'echo',
      'mcp__shoal__boom',
      'mcp__shoal__echo',
    ]);
    expect(handlers['mcp__shoal__echo']?.({ text: 'x' }).isError).toBe(false);
  });
});
