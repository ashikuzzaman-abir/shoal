import { html, raw } from 'hono/html';
import { styles } from './styles.ts';

export type Html = ReturnType<typeof html>;

export function layout(title: string, content: Html): Html {
  return html`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} - Shoal</title>
<style>${raw(styles)}</style>
</head>
<body>
<header class="site">
  <a class="brand" href="/issues">Shoal</a>
  <a class="button" data-testid="new-issue" href="/issues/new">New issue</a>
</header>
<main>
${content}
</main>
</body>
</html>`;
}
