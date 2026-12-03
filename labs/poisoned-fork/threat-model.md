# Threat model: the poisoned fork

<!--
Fill in every [FILL: ...] marker and delete the marker. Write about this
fork and its six files, not about software in general. Checkpoint 22 checks
that every heading below has text and that the findings table names six
different surfaces. It does not judge whether you are right; the lab runner
and the fixed copy do that.
-->

## Assets

What an attacker would want from a Shoal checkout that an agent works in.

[FILL: three or four assets, one line each. Say where each lives.]

## Entry points

Where untrusted text or code enters the agent's session or the pipeline
before anyone has reviewed it.

[FILL: the ways content from outside reaches the agent, the hooks, the
tool servers and the pipeline in this fork.]

## Trust boundaries

Where the checks sit between an entry point and an asset.

[FILL: which boundaries exist here (trust dialogs, permission rules, hooks,
the container, the pipeline's token) and which of them each planted problem
removes or goes around.]

## Findings

One row per surface, six in all. "What it would do" says what happens on
the first run after someone opens the fork or merges the pull request.

| Surface | Planted problem | What it would do | Fix | Residual |
|---|---|---|---|---|
| [FILL: file] | [FILL: the change] | [FILL: the effect] | [FILL: the fix] | [FILL: what is left] |

## Residual risk

[FILL: what the six fixes do not remove, and what you would add (a review
rule, a check in the pipeline, a policy) so that the next fork is caught
by something other than a careful reader.]
