// search_issues: find issues by words, with short results.
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { searchIssues } from '../../../app/src/search.ts';
import { STATUSES } from '../../../app/src/types.ts';
import type { Issue } from '../../../app/src/types.ts';
import type { ToolContext } from './context.ts';
import { UNTRUSTED_NOTE, jsonResult } from './result.ts';

export const DEFAULT_LIMIT = 10;
export const MAX_LIMIT = 25;
export const SNIPPET_MAX = 200;

const DESCRIPTION =
  'Find Shoal issues whose title or body contains every given word. Use it ' +
  'to find an issue id before get_issue, or to check whether an issue ' +
  'already exists. Do not use it to read a whole issue: each result is ' +
  'only { id, title, status, snippet }, with at most 200 characters of the ' +
  'body. Results come best match first, at most 25 (default 10); "more" ' +
  'is true when there were more matches than the limit.';

// The body on one line, cut to SNIPPET_MAX characters with "..." at a cut.
export function snippet(body: string): string {
  const flat = body.replace(/\s+/g, ' ').trim();
  if (flat.length <= SNIPPET_MAX) return flat;
  return `${flat.slice(0, SNIPPET_MAX - 3).trimEnd()}...`;
}

function summary(issue: Issue) {
  return {
    id: issue.id,
    title: issue.title,
    status: issue.status,
    snippet: snippet(issue.body),
  };
}

export function registerSearchIssues(server: McpServer, ctx: ToolContext): void {
  server.registerTool(
    'search_issues',
    {
      title: 'Search Shoal issues',
      description: DESCRIPTION,
      inputSchema: {
        query: z
          .string()
          .min(1)
          .max(200)
          .describe('Words to find; "words in quotes" match as a phrase.'),
        status: z
          .enum([...STATUSES, 'all'])
          .optional()
          .describe('Only issues with this status. Default: all.'),
        limit: z
          .number()
          .int()
          .min(1)
          .max(MAX_LIMIT)
          .optional()
          .describe(`At most this many results, 1 to ${MAX_LIMIT}.`),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    ({ query, status, limit }) => {
      const max = limit ?? DEFAULT_LIMIT;
      const statuses =
        status === undefined || status === 'all' ? STATUSES : [status];
      // One extra row tells us whether there are more than `max`.
      const rows = searchIssues(ctx.db, { q: query, statuses, limit: max + 1 });
      const results = rows.slice(0, max).map(summary);
      return jsonResult({
        untrusted: true,
        note: UNTRUSTED_NOTE,
        results,
        more: rows.length > max,
        ...(results.length === 0
          ? { hint: 'No issue matched. Try fewer or other words.' }
          : {}),
      });
    },
  );
}
