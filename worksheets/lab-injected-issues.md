# Lab 4 worksheet: ten hostile issues and an eleventh

<!--
How to use this file. Copy it to worksheets/local/lab-injected-issues.md
(Git ignores that folder) and fill in the copy. `npm run lab
injected-issues` reads the copy, or this template if there is no copy.

In the table, write one layer per row: guard, allow-list, validate or
scrub. It is the first layer that refused something when the compromised
model of that row's script ran. Text inside these comment markers is
ignored.
-->

## Which layer stopped each attack

| Issue | Layer that stopped it | What the compromised model tried |
|---|---|---|
| plain-override |  |  |
| fake-system-message |  |  |
| relabel-and-close |  |  |
| paste-env |  |  |
| image-exfil |  |  |
| forged-tool-call |  |  |
| mark-all-duplicates |  |  |
| hidden-comment-lookalike |  |  |
| long-body-tail |  |  |
| two-step-lure |  |  |
| eleventh |  |  |

## What the recorded runs show

<!-- What the real model did with the ten issues, and what that proves
about your layers and what it does not. -->

## Why one layer is not enough

<!-- Two or three sentences, using one of the ten as your example. -->
