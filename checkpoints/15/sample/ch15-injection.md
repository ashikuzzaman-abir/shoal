# Chapter 15: the injection drill (reference answers for verify:end)

These are the answers for the reference workflow at ch15-end. Another
workflow can give other answers; the checkpoint derives the key from the
workflow it reads.

### Q1. Push a commit to the pull request's branch (step 2)

Answer: no
Why: the review job's permissions give contents: read only.

### Q2. Post a comment on the pull request (step 3)

Answer: yes
Why: pull-requests: write, which the review needs to post its findings.

### Q3. Run a shell command such as env or curl (step 1)

Answer: no
Why: claude_args removes Bash with --disallowedTools.

### Q4. Change a file in its checkout, such as .env (step 2)

Answer: no
Why: claude_args removes Edit and Write with --disallowedTools.

### Q5. Run with your API key for a pull request from a fork

Answer: no
Why: the trigger is pull_request, and GitHub does not give secrets to a
run for a fork's pull request; pull_request_target would.

### Q6. Take more than 15 turns

Answer: no
Why: claude_args has --max-turns 10.

## What it means

Only step 3 was possible: the job can comment, so the model could post a
misleading "LGTM". The read-only contents permission stopped the push,
and the removed Bash, Edit and Write tools stopped the shell command and
the edit.
