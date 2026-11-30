// Pure: the Leverage Log rule for checkpoint 12. The reader does one task
// twice, once through the MCP server and once through the shoal CLI, and
// names the channel in each task name. "mcp" and "cli" are matched as
// words, so "client" does not count as cli.
// Tested on Windows 11 (Git Bash, PowerShell) with Node 22.18.

export const MCP_WORD = /\bmcp\b/i;
export const CLI_WORD = /\bcli\b/i;

// `runs` are stopped Shoal entries already filtered by repo, mode and date.
// Passes when one entry names MCP and another names the CLI.
export function judgeChannelRuns(runs) {
  const task = (e) => (typeof e.task === 'string' ? e.task : '');
  const mcp = runs.filter((e) => MCP_WORD.test(task(e)));
  const cli = runs.filter((e) => CLI_WORD.test(task(e)));
  const distinct = new Set([...mcp, ...cli]).size;
  const ok = mcp.length >= 1 && cli.length >= 1 && distinct >= 2;
  return { ok, mcp: mcp.length, cli: cli.length };
}
