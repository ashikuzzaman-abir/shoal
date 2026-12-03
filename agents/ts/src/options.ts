// The Agent SDK options for shoal-explain, as a plain object. Read-only by
// design: docs/specs/explain.md, "The options". No SDK import.
import type { ExplainConfig, ExplainOptions } from './types.ts';

export function buildOptions(_config: ExplainConfig): ExplainOptions {
  throw new Error('not built yet: see docs/specs/explain.md, "The options"');
}
