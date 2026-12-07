# lib — Portal helpers: recording, uploads, routing, flags, API-adjacent logic
Full index: `CLAUDE.index.md`

<!-- kg:meta repo=NIETE-Rumi dir=portal/src/portal/lib kg=90bdc1e55f04 gen=abc102ed93c6 overflow=374 rendered=2026-12-07 kg.py=1.1.0 -->

## Entry points
- `recordingSession.tsx` — provider holding the live lesson recording above the routes; start of the recorder chain
- `coachingSend.ts` — Send to Digital Coach: R2 presign/PUT then start; read before touching uploads
- Tests sit beside sources (*.test.ts(x)), vitest jsdom: `cd portal && npx vitest run src/portal/lib (covers every lib/*.test.ts(x), incl. live/ and assess/)`
<!-- read: map-read-niete-portal 2026-10-29 -->

## Children (generated)
| path | purpose |
|---|---|
| `assess/` | Coach Learning-assessment support: results maths, copy, offline visit store → `assess/CLAUDE.md` |
| `childTest/` | Coach child-test block machine, check form, local recordings and uploader → `childTest/CLAUDE.md` |
| `live/` | Live moves while a teacher records: tick state and Soniox stream tee → `live/CLAUDE.md` |
| … | 122 more → `CLAUDE.index.md` |

## Who reads this (generated)
- `useNewUi.ts` ← imported by `portal/src/App.tsx:36:e5e523e4` · `portal/src/lib/whatsapp.ts:2:0e65200b` (+40)
- `recordingSession.tsx` ← imported by `portal/src/App.tsx:27:274089c5` · `portal/src/portal/coach/observe/keptRecording.ts:3:5fd56703` (+24)
- … 67 more → `CLAUDE.index.md`

## Never (human)
- Keep leaderRole.ts in lock-step with the bot's LEADER_ROLES and dashboard/lib/leader-role.js (lib/leaderRole.ts:10)
- scoreBands.ts is a copy of the bot's bot/shared/config/score-bands.js; change both or neither (lib/scoreBands.ts:8)
- Browser upload rules must stay in step with the bot's KINDS list (lib/coachingUpload.ts:7)
<!-- read: map-read-niete-portal 2026-10-29 -->

## Tests (generated)
- `portal/src/portal/newui/coaching/RecordPage.test.tsx` (coachingUpload.ts, keepAwake.ts, lessonHandoff.ts, recordingSession.tsx, recordingStore.ts, recordingSupport.ts, useNewUi.ts)
- `portal/src/portal/newui/coaching/RecordPage.live.test.tsx` (coachingUpload.ts, lessonHandoff.ts, recordingSession.tsx, recordingStore.ts, recordingSupport.ts, useNewUi.ts)
- … 206 more → `CLAUDE.index.md`

## Related (generated)
- docs: `dashboard/views/CLAUDE.md`? · `docs/app-funnel-telemetry.md`? · `portal/src/portal/CLAUDE.md`?
