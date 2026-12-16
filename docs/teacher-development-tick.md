# Teacher Development Engine: the nightly tick

Part 1 of TDE v2 (queue #489). The engine (`bot/shared/services/teacher-development/engine.js`) is pure; the tick runs it for every enrolled teacher once a night.

## What runs
- `bot/workers/tde-tick-schedule.js` calls `tde-tick.service.js` `run()` hourly. Almost every call ends at once (`off`, `not_due`, `done_already`).
- Gates, in order: `app_settings tde_live` on, the PKT window (rule `tick.time_pkt`, default 03:00, 90 minutes), `claimTick`, the run marker `tde_tick:v1:run:<pkt date>`.
- Per teacher: last night's snapshot (`tde_tick_snapshots`) plus the DC and coach reports since, stepped in date order, then the time rules as of now (hold 7d, stuck 30d, coach window 21d, nudge by days, inactivity).
- A teacher that fails is counted and skipped; no run marker is written, so the next hourly tick retries (every write is an upsert).
- Outcome log: `tde_tick.run.<outcome>` with counts only.

## The switch `tde_act` (default off)
- Off, or the teacher not listed: decisions are written as `tde_engine_events` marked `dry_run` and a daily snapshot. No `tde_focus`, `tde_skill_readings` or `tde_skill_standing` writes.
- `{"on": true, "teachers": ["<users.id>", ...]}`: only those teachers act. No `teachers` key = every enrolled teacher; `[]` = nobody.
- The tick never sends anything to anyone. Reading `tde_focus` on a teacher's report is a later part.

## Rules are config rows
Every open call is a `tde_engine_rules` row for config `live-1` (migration `scripts/migrations/2026-12-16-tde-tick.sql`), never a constant. Defaults and meanings: `standing.js` `RULE_DEFAULTS` and the migration's row descriptions. Change a row, not the code.

## Events
Upsert key `(config_version, teacher_id, tick_date, rule_key, skill_key)`; the last event under a key wins within a night. Event types added: `inactive, maintenance_entered, coach_window_opened, skill_rested, recalibrated`.

## Proof
`bot/shared/services/teacher-development/tick-backfill.js` replays the 100-teacher snapshot night by night; the service output must equal `replayDaily` (`tests/teacher-development/tick-backfill.test.js`).

## Teacher messages (TDE v2 part 4, queue #492)
Three messages ride the tick's events: **focus start** (`focus_set`, `focus_switched`), **end of week** (the week-end weekday, a rule row, default Saturday) and **focus close** (`focus_cleared`, `skill_rested`; it names the next skill of the same night's decision, so a close and the next focus are one message). Code: `bot/shared/services/teacher-development/messages/`; wording: `bot/shared/templates/tde-messages.template.js` (DRAFT, the operator's; nothing is submitted to Meta).
- **Dark.** `app_settings tde_messages`, seeded `{"mode":"off"}`. `dry` composes and logs `tde_messages.dry` for the listed teachers, no ledger row, no send, dry events included. `send` reaches only `teachers`, only real (acted) events, only template names in `templates`. No `teachers` key = nobody.
- **Shape of the weekly usage report:** template only (no free-text fallback; an unapproved name is a logged skip), unique ledger row per teacher, kind and key (`tde_teacher_messages`), the teacher's `preferred_language` (English floor), Saturday-style send window 09:00-20:59 PKT, quiet-week skip.
- **Cap:** the ask cap (`caps.js`): at most `messages.weekly_cap` asks plus TDE messages in 7 days, focus messages never two mornings running (they wait, and expire after `messages.expire_after_days`); the week-end message is skipped when capped, never sent late.
- **Rules** are `tde_engine_rules` rows `messages.*` (migration `2026-12-16-tde-messages.sql`); the per-skill journey text is `messages.journey.<code lowercase>` = `{"en","ur"}`, not seeded, no row = the start message is skipped.
- **Dry run for one account:** `scripts/tde-messages-dry-run.js` (read-only GET).
