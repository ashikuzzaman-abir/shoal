# Data-handling questions

These are questions, not answers. The answers depend on your plan, your
contract and your law, and they belong to the people who own them: security,
legal, procurement and whoever owns the data. Ask them before the pilot
starts and write each answer next to its question, with the name of the
person who gave it and the date. An unanswered question is a reason to keep
that kind of work out of the pilot.

Shoal holds fake data only, so this copy leaves the answers blank.

1. What leaves the machine in a session? Think of the prompt, every file the
   agent reads, the output of every command it runs, and anything a tool
   fetches, and ask where each of them is sent.
   Answer: [EXAMPLE: who answered, when, and what they said]

2. How long is that data kept by the provider, who can read it there, and
   can the retention be shortened for our organisation?
   Answer: [EXAMPLE: the period, the setting that controls it, and who owns
   the setting]

3. Is any of it used to train a model, under the plan and the terms we have
   signed, and where is that written down?
   Answer: [EXAMPLE: the clause or page, and who confirmed it]

4. Where is the data processed and stored, in which regions and by which
   sub-processors, and do any of our customers' contracts or our own rules
   restrict that?
   Answer: [EXAMPLE: the regions and the list, and who checked it against
   the contracts]

5. What stays on the developer's machine, and for how long: transcripts,
   logs, caches, the Leverage Log? Who can read them, and who deletes them
   when someone leaves the pilot or the company?
   Answer: [EXAMPLE: the folders, the retention setting and the owner]

6. Which data may never reach an agent, in any session: secrets, real
   customer records, personal data, regulated data, unreleased financials?
   How is that enforced, by rule, by permission, by hook, and how would we
   know if it failed?
   Answer: [EXAMPLE: the classification list and the controls named in
   `managed-settings.example.json` and `.claude/settings.json`]

7. Which tools may the agent reach beyond the repository, for example MCP
   servers, the web or the issue tracker, and what can each one read and
   write on our behalf? Who approves a new one?
   Answer: [EXAMPLE: the approved list and the approver]

8. If something sensitive does reach an agent, who do we tell, in what time,
   and what do we do about the data, the key or the customer?
   Answer: [EXAMPLE: the incident route and the person who owns it]
