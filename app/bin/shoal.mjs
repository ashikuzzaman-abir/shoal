#!/usr/bin/env node
// Entry point for `npm link`: registers tsx so the TypeScript source runs
// directly, then hands the command line to the CLI.
import { register } from 'tsx/esm/api';

register();
const { run } = await import('../src/cli/main.ts');
process.exitCode = await run(process.argv.slice(2));
