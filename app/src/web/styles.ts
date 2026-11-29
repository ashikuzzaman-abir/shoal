// One inline stylesheet for every page. Light and dark follow the browser.
export const styles = `
:root {
  color-scheme: light dark;
  --bg: #f7f8fa;
  --panel: #ffffff;
  --text: #1c2430;
  --muted: #5d6b7c;
  --line: #d9dee6;
  --accent: #1d5fd1;
  --accent-text: #ffffff;
  --danger: #b3261e;
  --danger-bg: #fdecea;
  --open: #1b6e3c;
  --progress: #8a5a00;
  --closed: #5d6b7c;
}
@media (prefers-color-scheme: dark) {
  :root {
    --bg: #11151b;
    --panel: #1a2029;
    --text: #e6eaf0;
    --muted: #9aa7b8;
    --line: #2d3644;
    --accent: #6ea2ff;
    --accent-text: #0d1117;
    --danger: #ff8a80;
    --danger-bg: #3a1c1a;
    --open: #5fd18a;
    --progress: #f0b84a;
    --closed: #9aa7b8;
  }
}
* { box-sizing: border-box; }
body {
  margin: 0;
  background: var(--bg);
  color: var(--text);
  font: 16px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif;
}
a { color: var(--accent); }
header.site {
  display: flex;
  gap: 1rem;
  align-items: center;
  justify-content: space-between;
  padding: 0.75rem 1rem;
  background: var(--panel);
  border-bottom: 1px solid var(--line);
}
header.site a.brand { font-weight: 700; text-decoration: none; color: var(--text); }
main { max-width: 60rem; margin: 0 auto; padding: 1rem; }
h1 { font-size: 1.5rem; margin: 0.5rem 0 1rem; }
h2 { font-size: 1.1rem; margin: 1.5rem 0 0.5rem; }
nav.filters { display: flex; flex-wrap: wrap; gap: 0.5rem; margin-bottom: 1rem; }
nav.filters a {
  padding: 0.25rem 0.75rem;
  border: 1px solid var(--line);
  border-radius: 999px;
  text-decoration: none;
  background: var(--panel);
}
nav.filters a[aria-current="page"] {
  background: var(--accent);
  color: var(--accent-text);
  border-color: var(--accent);
}
.table-wrap { overflow-x: auto; }
table { width: 100%; border-collapse: collapse; background: var(--panel); }
th, td {
  text-align: left;
  padding: 0.5rem 0.75rem;
  border-bottom: 1px solid var(--line);
}
th { color: var(--muted); font-weight: 600; font-size: 0.85rem; }
.status { font-weight: 600; font-size: 0.85rem; }
.status-open { color: var(--open); }
.status-in_progress { color: var(--progress); }
.status-closed { color: var(--closed); }
.priority { font-size: 0.85rem; }
.priority-high { font-weight: 600; }
.priority-urgent { color: var(--danger); font-weight: 600; }
.overdue { color: var(--danger); font-weight: 600; }
.muted { color: var(--muted); }
.labels a {
  display: inline-block;
  margin: 0 0.25rem 0.25rem 0;
  padding: 0 0.5rem;
  border: 1px solid var(--line);
  border-radius: 999px;
  font-size: 0.85rem;
  text-decoration: none;
}
.card {
  background: var(--panel);
  border: 1px solid var(--line);
  border-radius: 8px;
  padding: 1rem;
  margin-bottom: 1rem;
}
.body-text { white-space: pre-wrap; overflow-wrap: anywhere; }
form.search { display: flex; flex-wrap: wrap; gap: 0.5rem; margin-bottom: 1rem; }
form.search input { min-width: 16rem; }
form.stack { display: grid; gap: 0.75rem; max-width: 40rem; }
label { display: grid; gap: 0.25rem; font-weight: 600; }
input, textarea {
  font: inherit;
  padding: 0.5rem;
  color: var(--text);
  background: var(--bg);
  border: 1px solid var(--line);
  border-radius: 6px;
}
textarea { min-height: 7rem; }
button, .button {
  font: inherit;
  padding: 0.4rem 0.9rem;
  border-radius: 6px;
  border: 1px solid var(--accent);
  background: var(--accent);
  color: var(--accent-text);
  cursor: pointer;
  text-decoration: none;
}
button.secondary { background: transparent; color: var(--accent); }
button[disabled] { opacity: 0.5; cursor: default; }
.actions { display: flex; flex-wrap: wrap; gap: 0.5rem; }
.error {
  padding: 0.5rem 0.75rem;
  border-radius: 6px;
  color: var(--danger);
  background: var(--danger-bg);
  border: 1px solid var(--danger);
}
ul.comments { list-style: none; margin: 0; padding: 0; }
ul.comments li { padding: 0.75rem 0; border-bottom: 1px solid var(--line); }
`;
