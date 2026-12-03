import { describe, expect, it } from 'vitest';
import { LIMITS } from './config.ts';
import { buildOptions } from './options.ts';

const options = buildOptions({ model: 'a-model', cwd: '/repo' });
const WRITE = ['Bash', 'Edit', 'Write', 'NotebookEdit', 'WebFetch', 'WebSearch'];

describe('buildOptions', () => {
  it('offers only the read and search tools', () => {
    expect([...options.tools].sort()).toEqual(['Glob', 'Grep', 'Read']);
    expect([...options.allowedTools].sort()).toEqual(['Glob', 'Grep', 'Read']);
    for (const tool of WRITE) {
      expect(options.tools).not.toContain(tool);
      expect(options.allowedTools).not.toContain(tool);
      expect(options.disallowedTools).toContain(tool);
    }
  });

  it('asks nothing and bypasses nothing', () => {
    expect(options.permissionMode).toBe('dontAsk');
    expect(options).not.toHaveProperty('allowDangerouslySkipPermissions');
  });

  it('loads no project, user or local settings', () => {
    expect(options.settingSources).toEqual([]);
  });

  it('restates the repository deny rules for the secret files', () => {
    const rules = options.disallowedTools.join(' ');
    expect(rules).toContain('Read(./.env)');
    expect(rules).toContain('secrets.local.json');
  });

  it('caps turns and cost, with defaults and overrides', () => {
    expect(options.maxTurns).toBe(LIMITS.maxTurns);
    expect(options.maxBudgetUsd).toBe(LIMITS.maxBudgetUsd);
    const small = buildOptions({
      model: 'm',
      cwd: '/repo',
      maxTurns: 2,
      maxBudgetUsd: 0.01,
    });
    expect(small.maxTurns).toBe(2);
    expect(small.maxBudgetUsd).toBe(0.01);
  });

  it('takes the model from its argument, never a literal', () => {
    expect(options.model).toBe('a-model');
    expect(options.cwd).toBe('/repo');
  });

  it('asks for the structured answer', () => {
    expect(options.outputFormat.type).toBe('json_schema');
    expect(options.outputFormat.schema.required).toContain('likely_files');
  });
});
