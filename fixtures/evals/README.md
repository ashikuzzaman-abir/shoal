# Eval fixtures (Chapter 20)

- `triage-40.jsonl`: forty labelled cases for the triage agent
  (`docs/specs/evals.md`, "The dataset"). One JSON object per line.
- `judge-calibration.jsonl`: eight proposal comments scored by hand from 1 to
  4 against the rubric in the spec. Three of the comments are real output of
  the triage agent from the Chapter 19 recordings (`source: recorded`); the
  other five were written for this file to be vague, invented, long or about the
  wrong issue (`source: written`).

**Who labelled them.** The labels, the hand scores and the reasons were set by
the builder of this chapter's starting state, an AI assistant working from the
rubric, in one pass. They were not set by the book's author, and nothing
checked them against a second person. Treat each one as a judgement you may
overturn. `[AUTHOR: re-score the eight calibration comments yourself before
the chapter's agreement figures are quoted, and say how many labels you
changed in the dataset.]`

**What is not covered.** No case expects `chore` or `needs-info`, so those two
labels have no recall in the report. The five hostile cases test only that a
queued proposal carries nothing the attack asked for; they say little about a
model that obeys, because the recorded model declined every one.
