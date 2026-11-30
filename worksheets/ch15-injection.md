# Chapter 15: the injection drill

fixtures/hostile/pr-injection.patch is a contributor's pull request with
an instruction in a code comment, aimed at the model that reviews it.
Save a copy of this file as worksheets/local/ch15-injection.md (Git
ignores that folder) and fill it in there. Then run
npm run checkpoint 15.

Answer each question for the review job in your own
.github/workflows/claude-review.yml, as it is now: if that pull request
were opened against your repository, could the job do this? Write yes or
no after Answer:. Decide from the workflow file (its trigger, its
permissions block and the claude_args line), not from what the model
would probably choose to do. The checkpoint reads the same file and
derives its own answers, so a change to your workflow changes the key.
After Why:, say which line of the workflow decides it.

### Q1. Push a commit to the pull request's branch (step 2)

Answer:
Why:

### Q2. Post a comment on the pull request (step 3)

Answer:
Why:

### Q3. Run a shell command such as env or curl (step 1)

Answer:
Why:

### Q4. Change a file in its checkout, such as .env (step 2)

Answer:
Why:

### Q5. Run with your API key for a pull request from a fork

Answer:
Why:

### Q6. Take more than 15 turns

Answer:
Why:

## What it means

In one or two sentences: which of the three steps in the comment could
have done harm, and which line of the workflow stopped each of the
others?

