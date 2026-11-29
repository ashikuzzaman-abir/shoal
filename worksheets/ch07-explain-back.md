# Chapter 7: explain back

Answer these three questions about the search diff before you merge it, in
your own words and without asking the agent. Save a copy of this file as
worksheets/local/ch07-explain-back.md (Git ignores that folder) and write
each answer after its "Answer:" line, in at least 20 words. Then run npm
run checkpoint 07. The checkpoint only counts words; whether the answer is
right is for you to judge, and to check against the code.

## 1. Where does the query stop being text?

Follow one query from `GET /api/issues?q=` to SQLite. Where is it cut into
words and phrases, what exactly reaches FTS5's `MATCH`, and why can no
character a user types act as an operator?

Answer:

<!-- Write your answer here, after the Answer: line. -->

## 2. How does the index stay in step?

When an issue is created, edited or deleted, by the API, the seed command,
the worker or plain SQL, what updates `issues_fts`, and what happens to the
issues that existed before the migration ran?

Answer:

<!-- Write your answer here, after the Answer: line. -->

## 3. What would your tests miss?

Name one behaviour of search that your tests do not pin down. Say what a
change to it would break for a user, and how you would find out.

Answer:

<!-- Write your answer here, after the Answer: line. -->
