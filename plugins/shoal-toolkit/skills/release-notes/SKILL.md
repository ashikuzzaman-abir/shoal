---
name: release-notes
description: Write the release notes for a Shoal tag. Lists the commits since the previous tag and adds a short entry at the top of CHANGELOG.md. Run it by hand as /release-notes, optionally with the previous tag.
argument-hint: "[previous-tag]"
disable-model-invocation: true
---

# Write the release notes

## 1. List what changed

Run the bundled script from the repository root:

```text
node ${CLAUDE_SKILL_DIR}/scripts/changes-since.mjs $ARGUMENTS
```

With no argument it starts from the newest `chNN-end` tag before `HEAD`;
with one, from that tag. It prints each commit since then, oldest first,
with its date, subject and the files it touched, and then the files changed
but not committed yet. Read that list; it is the only source for the entry.

## 2. Write the entry

Add one section at the top of `CHANGELOG.md`, under the introduction and
above the previous entry, in this form. If the file does not exist yet,
create it with a `# Changelog` title line first.

```markdown
## Chapter N (since chMM-end), YYYY-MM-DD

- One line per change a reader would notice, in plain words.
- Name the backlog task (SH-0NN), migration, route or command it adds.
```

- `chMM-end` is the tag the list starts from, as the script prints it.
  Name no other tag: a tag that does not exist yet is a guess.
- Use the date of the newest commit in the list, or today's date in UTC if
  the work is not committed yet.
- Three to six bullets. Group small commits; leave out formatting-only and
  test-only commits unless they are the change.
- Describe only what the commits and files show. No invented features, no
  praise, no future plans.
- British spelling; lines within 80 columns.

## 3. Check it

Show the new section to the person who asked, with the list it came from,
and change nothing else in the file.
