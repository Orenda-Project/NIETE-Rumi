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

## The debrief context pack (queue #491, TDE v2 part 3)
What the engine knows about one teacher, for the debrief: `bot/shared/services/teacher-development/context-pack.js` (pure) and `debrief-pack.js` (switch, loader, pin). No new table, no migration: the pack is rebuilt from the teacher's reports before the visit, her last two promises and the engine config.

- **Contents.** The focus (skill, day it began); per skill the newest reading, the last `context.history_readings` readings (default 5) and a trend word (`up|down|flat|new|none`, `context.trend_delta` default 0.25); the day of the last HITL and the last DC report; the last action item, **both** the previous debrief's commitment (`analysis_data.teacher_delivery.notes.commitment_sw`) and the DC commitment card (`prioritized_action`), `context.last_action_sources` = `both|debrief|dc`; the visit reason from part 2, null when there is none. All `context.*` rules live in `tde_engine_rules`, defaults in `standing.js` `RULE_DEFAULTS`.
- **Band numbers are never shown.** The raw pack holds them (for tests and the judge's own use); `coachView()` is the only thing handed to a builder, and has words and dates only. The view is never stored in a guide or a report.
- **The switch `tde_debrief_pack`** (default absent = off): `{"on": true, "teachers": ["<users.id>"], "notes": false, "judge": false}`. `on` + a listed teacher computes the pack for her only (no `teachers` key = nobody). `notes` / `judge` also hand the view to the notes builder (`context` option of `buildGuidePrompt`, `buildFocusGuide`) and to the judge (`buildCoachFeedbackPromptI18n`, `withFocus`). **The prompts do not read it yet**: the bytes sent to the model are identical with or without it (`tests/teacher-development/debrief-pack-wiring.test.js`). The prompt text is the operator's.
- **Focus line.** `focusFor()` serves the engine's `tde_focus` row for a teacher `tde_act` lists (off, or not listed, or no row yet: the enrolment, as before). `tde-gate.js` `skillFor()` names the skill behind it.
- **A focus that changes between visit and debrief: the debrief keeps the visit's.** `visitFocus()`: notes already written keep their skill; else the focus the engine held on the visit day (`tde_tick_snapshots`); else today's. A pin never turns a focus on.
- **Look at a pack:** `node bot/scripts/tde-debrief-pack.js --teacher <users.id> [--session <coaching_sessions.id>]` (read-only; prints the coach view, and the raw pack with `--raw`).

## Part 2: HITL visit recommendations (queue #490)
The same tick decides, per teacher, whether a HITL visit (coach or principal) is needed and why, and keeps a ledger. Dark for everyone by default.

- **Decision** (`visit-need.js`, pure): six reasons from the doc, each a `visit.*` row of `live-1` (migration `2026-12-16-tde-visits.sql`): `escalate_coach` (the engine's escalate_coach event, due 3 d), `severe_slip` (regression_queued with severe, 3 d), `inactive` (no DC in X days, 7 d), `new_focus` (focus_set / focus_switched, 7 d), `no_hitl` (no HITL in `visit.no_hitl_days` = 21, or never, 7 d), `low_confidence` (standing confidence of the focus skill below `visit.low_confidence_below` = 0.8, 14 d). `visit.reasons` turns each on or off; `visit.enabled` turns the lot off. Defaults live in `visit-need.js` `ROW_DEFAULTS` and a test keeps them equal to the migration.
- **Ledger** (`tde_visit_recommendations`): one OPEN row per teacher and version: why (every current reason, most urgent first), due date, status. A later night adds reasons to the same row and keeps the earliest due date. It closes (`done`, with the session) when a HITL observation of that teacher created AFTER the row was opened exists (any coach or principal, `observation_type = 'leader_observation'`, not failed or cancelled): the tick closes it, and the app already stops offering it. Not a hook in `markDone`: the observation row that `markDone` fires on is what the tick and the read query look at, so the live capture path is untouched. Planning is `visit-ledger.js` (pure); the stores apply it.
- **Switch `tde_visits`** (default `{"on": false}`): `teachers` = whose rows the tick writes (absent = every enrolled teacher, `[]` = nobody); `coaches` = which leaders (coach or principal `users.id`) see the list and the order (absent = every leader, `[]` = nobody). Independent of `tde_act`. Needs `tde_live` on too. Off: nothing written, nothing extra read (`tickTeacher` skips the HITL read).
- **Routing at read time**: a coach's teachers are her schools' (`leader_schools`), a principal's her own school's (`users.school_id`), the patch every coach-app screen uses; a school with both puts the row in both lists (`visit.routing`: both | coach | principal). Never a row for herself.
- **Coach and principal apps**: `GET /api/portal/coach/visit-recs` (`dashboard/services/tde-visit-recs.service.js`) returns `{on:false}` after one read for any leader the switch does not show. For a leader it shows: Home's Needs you card "Visits recommended" (reason, due, opens the booking), and the teacher lists in New visit (coach) and Pick the teacher (principal) in the TDE order. The WhatsApp /observe picker (`leader-source.listTeachers`) reorders the same way (`assignment/tde-visit-order.js`). `prioritise.js` is not touched.
- **List order** (`visit-order.js`, one function for all three): recommended visits first (soonest due, then reason rank), then teachers never observed, then the oldest last HITL observation. `visit.leader_order` = `any_hitl` (default: anybody's HITL, so a principal sees a coach's visit) or `own`.
- **WhatsApp coach notice, built dark** (`tde-visit-notice.service.js`): switch `tde_visit_notice` (default off) AND a `template` name. No template has been submitted, so nothing can send. One message per open row to each coach of the school; `notified_at` set only after Meta accepts; capped; a principal is not messaged.
- **Switching on for one teacher and one coach** (prod, after the main merge and migration): `UPDATE app_settings SET value = '{"on": true, "teachers": ["<teacher users.id>"], "coaches": ["<coach users.id>"]}' WHERE key = 'tde_visits';` Off again in 30 seconds: `{"on": false}`.
