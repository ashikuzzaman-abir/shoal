// The two JSON Schemas in agents/schemas/, shared by both languages.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

function load(name: string): Record<string, unknown> {
  const url = new URL(`../../schemas/${name}`, import.meta.url);
  return JSON.parse(readFileSync(fileURLToPath(url), 'utf8')) as Record<
    string,
    unknown
  >;
}

// What the model must return. Simple keywords only: it goes to the SDK's
// outputFormat.
export const ANSWER_SCHEMA = load('explain-answer.schema.json');

// What shoal-explain returns.
export const RESULT_SCHEMA = load('explain-result.schema.json');
