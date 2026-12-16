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
