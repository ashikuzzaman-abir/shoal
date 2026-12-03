import { describe, expect, it } from 'vitest';
import { WORDINGS, abReport, firstToolUse, formatReport, loadCases } from './ab.ts';
import { repoRoot } from './config.ts';
import { schemaContext } from './tools/context.ts';
import { toolDefs } from './tools/defs.ts';
import type { WireMessage } from './types.ts';

const root = repoRoot();
const cases = loadCases(root);
const defsFor = (w: 'A' | 'B') =>
  toolDefs(schemaContext(root), { findDuplicates: w });
const call = (name: string, input: Record<string, unknown>): WireMessage[] => [
  {
    type: 'assistant',
    session_id: 's',
    message: {
      role: 'assistant',
      content: [{ type: 'tool_use', id: 't', name, input }],
    },
  },
];

describe('firstToolUse', () => {
  it('strips the server prefix and ignores text before the call', () => {
    const messages = call('mcp__shoal__find_duplicates', { issue_id: 1 });
    expect(firstToolUse(messages)).toEqual({
      name: 'find_duplicates',
      input: { issue_id: 1 },
    });
    expect(firstToolUse([])).toBeNull();
  });
});

describe('abReport', () => {
  it('counts right tools and valid arguments per wording, without a verdict', () => {
    const report = abReport(cases, defsFor, (c, w) =>
      w === 'A' && c.id === 'dup-direct'
        ? call('find_duplicates', { issue_id: 'fourteen' })
        : call(c.expect.tool, c.expect.args),
    );
    const [a, b] = report.rates;
    expect([a?.right_tool, a?.valid_args, a?.n]).toEqual([8, 7, 8]);
    expect([b?.right_tool, b?.valid_args, b?.n]).toEqual([8, 8, 8]);
    expect(report.verdict).toBeNull();
    expect(WORDINGS).toEqual(['A', 'B']);
    expect(formatReport(report)).toMatch(/no verdict/);
  });
});
