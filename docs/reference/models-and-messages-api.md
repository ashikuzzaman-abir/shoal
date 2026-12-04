# Models and the Messages API

Checked against the models overview page and the effort and extended
thinking pages as read on 2026-12-04. No API call was made for this table.

| Fact | Value | Notes |
|---|---|---|
| Claude API IDs used by the book's recordings | `claude-haiku-5-5` and `claude-sonnet-5-5` | `config/models.json` in Shoal maps each job to one of them |
| Haiku 5.5 retirement | Not sooner than 7 October 2027 | From the models overview page |
| Thinking and `max_tokens` | Thinking tokens count toward `max_tokens` | A small cap can be spent before any text appears |
| Effort | `output_config.effort` takes `low`, `medium`, `high`, `xhigh` or `max` | The model's default applies when the field is omitted |

Shoal names model IDs in more places than `config/models.json`. At the tag
`ch24-end-v2`, 215 files contain one, among them the recorded fixtures, the
eval reports and the checkpoint rules; they name the model each recording
was made with.

Prices are listed on the pricing page and are not restated here, because
they change.
