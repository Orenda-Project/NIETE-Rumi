# DC prompt store (q484)

The Digital Coach's prompts can live as versioned rows in the database. **Storage only: no prompt text changes.** The code
prompt stays the fallback for good, and a switch (default OFF) decides who reads the rows.

| Piece | Where |
|---|---|
| Tables `prompt_versions` (immutable), `prompt_labels`, `prompt_label_changes` (trigger-written, append-only) | `infrastructure/supabase/migrations/V1.10.21__prompt_store.sql` |
| Runtime store: switch, 60 s label cache that keeps the last good value, sha and rubric checks, code fallback | `bot/shared/services/prompts/prompt-store.js` |
| `{{slot}}` rendering (one pass; a slot with no value throws, so the code prompt is used) | `bot/shared/services/prompts/template.js` |
| Seed: byte-for-byte copies of the code prompts, checked against the goldens before and after | `bot/scripts/seed-dc-prompts.js`, `bot/shared/services/prompts/dc-seed.js` |
| Goldens: 52 renders of the 9 prompts (5 fixed system prompts, the v6 lesson prompt, the focused report, voice note and debrief) | `bot/tests/dc-prompts/` |

## The switch

`app_settings.dc_prompt_source`: `code` (default) | `candidate` | `production`. Same map shape as the other DC switches
(`{"*": "code", "user:<users.id>": "production", "role:coach@ict": "candidate"}`; see `coaching/fico-rubric-switch.js`).
`code` reads no prompt table. Flipping it needs no deploy (30 s cache).

## What is refused (the code prompt runs instead, with a warning)

No label or version, a body whose sha256 differs from its row, a rubric hash that is not the code's (the rubric data moved:
reseed as a new version), a `{{slot}}` code does not fill, or any read error. A stored prompt with the same text as the
code's keeps the code's `prompt_version` stamp; a different text stamps `db:<key>@v<N>`.

## Who may move a label

`draft` is free. `candidate` and `production` are a person's act (`setLabel` refuses an agent's name), recorded under their
name in `prompt_label_changes`. Rollback is moving the label back. Prod needs the operator's typed go for the migration, the seed
and any switch value other than `code`.

## Seeding

```bash
set -a; . ./.env.sandbox; set +a
node bot/scripts/seed-dc-prompts.js --target sandbox            # dry run
node bot/scripts/seed-dc-prompts.js --target sandbox --apply
```
Idempotent. A changed code prompt is refused until its golden is regenerated on purpose (`node bot/tests/dc-prompts/write-goldens.js`).

## Proving it on a database (q484)

`bot/scripts/verify-dc-prompt-store.js --target sandbox|staging --user <uuid> [--set-switch | --clear-switch]` turns the switch on for
ONE user (`app_settings.dc_prompt_source = {"user:<uuid>":"production"}`), then builds every prompt the Digital Coach builds
(dc11, dc2, dc2s, the notes scorer, FICO-S, the lesson template, the focused report, the voice note, the debrief) through the
store and checks: the text equals the code's, the stamp is unchanged, the store logged the sha it served, and a different user
still gets the code. It never moves a candidate or production label (a person's act).
