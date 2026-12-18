# Debrief judge, 10 behaviours (queue #498, phase 2 of #423)

`prompt.txt` is **Rifat Yasmeen's judge prompt, verbatim** (her "Debrief Judge Prompts v2" page, updated 4 Dec 2026, with her
round-2 rules 6a-6c). It is the operator's, by hand: nothing here edits it. `prompt.sha256` pins it and
`bot/tests/observe/debrief-judge-v10-prompt.test.js` fails on any change, so a prompt edit is always a deliberate one.
The code adds only the glue the evals used: a `PREVIOUS_STEP:` line and the transcript.

Behind `app_settings.debrief_judge_v10` (off unless `true`). New debriefs only; nothing is re-scored.
Rifat's three open fixes from #482 are NOT in here: see the proposed diff in the queue #498 report.

## Switch values (added 18 Dec, queue #498)

`app_settings.debrief_judge_v10`: `true` = every coach; a list of coach user ids = those coaches only (the convention of
`coach_reports_app`); anything else or no row = off. Used to keep staging off except a test coach.
