# Pre-visit brief in the coach app — report (queue #474, bead bd-jphyet)

## Result
The coach pre-visit brief (strength, growth area, 2–3 moves, band trend, never a number) now shows on the coach app's visit page, from the SAME builder the WhatsApp /observe Flow uses. For a teacher on the Skills Development focus (`sd_focus`) its first line is **"Working on <Skill> since <Date>"**. Live on sandbox and staging. Production is parked for the operator's go.

Placement mockup (phone, real builder output): `docs/mockups/bd-jphyet-previsit-brief.html` · operator page `page:pre-visit-brief-app-placement`.

## Step 0 — the gap was real (prod, read-only)
- `LeaderSource.buildBrief` had ONE caller: the WhatsApp Flow's visit-picker brief screen. The portal/app had no brief.
- `coach_observe_app_only` = true on prod since 2026-12-08 10:36Z: coaches reach /observe only through the app, so they stopped seeing the brief.
- **Not obtained:** briefs shown per day before/after 8 Dec. The Axiom query was stopped by the pedagogy-publish-gate hook (false positive on `axiom-q.sh`); I did not bypass it. To do: run the count in Axiom `niete-logs` for the brief-screen event.

## What was built
- Bot: `POST /api/internal/observe/brief` (internal key) in `bot/shared/routes/observe-brief-internal.routes.js`. Runs `buildBrief` + `buildBriefViewModel`; returns the card fields plus `focus: {indicator, source}`.
- Dashboard: `GET /coach/brief?teacher=&school=` (`dashboard/routes/coach-brief.routes.js`). Coach id comes from the session, never the request. 401 no session, 400 no teacher, 502 bot down, `Cache-Control: private, no-store`.
- App: `VisitBrief.tsx` card on `CoachVisit.tsx`, above Start/Upload recording, only for an upcoming visit with a known teacher. Draws nothing if the call fails (the visit page never breaks). English and Urdu (RTL).
- Principal app: NOT included on purpose. Principals still have the WhatsApp brief. `ObserveRoutes.loadBrief` is optional, so adding it later is one line.
- Focus line, FOCUS PATH ONLY (`observe-brief-focus.js`): teacher must be named in `sd_focus`; otherwise nothing extra is read and the brief is unchanged.
  - Skill: Skill Engine `tde_focus` (active config version) → `tde_skills`; if the engine has no row, the sd_focus indicator → `tde_indicator_skill_map` (fico_v6) → `tde_skills`.
  - Date: `tde_focus.since`; else the entry's own `since`; else the day the sd_focus row was created (same date the debrief notes say).
  - The response says which was used: `focus.source` = `engine` | `sd_focus_row`.
- #472 hook: `focus.indicator` rides in the response. Moves are not pinned (ship-only-live-for-everyone, as briefed). No prompt changes.

## What production will show today (read-only)
- `sd_focus` names ONE teacher (indicator C1), row created 9 Dec. `tde_focus` and `tde_engine_events` are EMPTY on prod (engine is a dry run). So the line reads **"Working on Ask, listen and respond since 9 Dec"**, source `sd_focus_row`.
- Caveat: that date is the whole row's creation day, not per teacher. A per-teacher `since` in the entry fixes it with no code change.

## Where it is
| Stage | Ref |
|---|---|
| Sandbox | PR #6822 (squash 6ef6cc30d8) merged; follow-up PR #6838 (gate fixes) |
| Staging | PR #6826 merged (1231782bad); bot route answers 400 on empty body |
| Production | NOT done — parked, needs the operator's typed go |

## Checks
- Red-first: bd-proof RED recorded against pristine sandbox, GREEN on the branch (acceptance/RED/GREEN all OK).
- Bot jest (focus + internal + card): green. Dashboard route test 5/5. Portal `CoachVisit.brief` 6/6.
- Sandbox live: route 400 on empty body; Urdu no-data brief; with a temporary sd_focus row, `focus_text` = "Working on Ask, listen and respond since 11 Dec". The temporary row was DELETED (verified empty).
- Staging live: real brief call returns a full Urdu brief; `focus` null because staging has no sd_focus row (control behaviour, unchanged).
- Staging baseline gate: failed first on two items I introduced (tde_ tables missing from `00_complete-schema.sql`; two phone-shaped strings in a dashboard test). Fixed. Items still red are pre-existing and fail on staging itself (language-single-source, source-hygiene, env-template, copy-deck joiners, orphan-modules, taleemabad-strip, schema-completeness ab_* and call_*, phone fixtures in other test dirs).
- Sandbox PR #6822's `test (22)` red is the engine-bridge `attendance-portal-presence` failure, also red on sandbox itself.

## Honest limits
- Not walked in the app UI as a logged-in coach (no coach web login available overnight). Covered by the portal render tests (6), the staging brief API call, and the mockup. The prod step should be followed by one real coach walk.
- No per-day before/after counts (see Step 0).
- Local-only: `portal/vitest.local.config.ts` (stub aliases; stale shared `node_modules`). Never commit. A few portal/bot suites fail identically on pristine sandbox for the same reason.
- Scratch worktree `/tmp/claude-1000/s/443298239120/scratchpad/base-wt` left in place (its removal was blocked by the gate).
- Dashboard route test was written after the route, not before (the bot and portal tests were red first).

## Parked prod step
Staging → main cherry-pick PR of the brief (all coaches; bug-class gap) plus a cherry-pick of the gate fixes. Needs a typed go: main auto-deploys to NIETE prod. No env var or DB change is needed (the route uses the existing internal key; the tde_ tables already exist on prod).
