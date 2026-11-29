// Tidepool: formats a plain-text notes file as Markdown on stdout.
import { readFileSync } from 'node:fs';

export function format(text) {
  const lines = text.split(/\r?\n/).map((l) => l.replace(/\s+$/, ''));
  while (lines.length > 0 && lines.at(-1) === '') lines.pop();
  return lines
    .map((line, i) => {
      if (i === 0 && line !== '') return `# ${line}`;
      if (line.startsWith('* ')) return `- ${line.slice(2)}`;
      return line;
    })
    .join('\n');
}

const file = process.argv[2];
if (file) console.log(format(readFileSync(file, 'utf8')));
