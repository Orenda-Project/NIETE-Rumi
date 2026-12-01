# coaching — Old-UI teacher Coaching pieces: record/send panel, lesson page, library picker
Full index: `CLAUDE.index.md`

<!-- kg:meta repo=NIETE-Rumi dir=portal/src/portal/components/coaching kg=bfa519e71b1e gen=a0ae83bf4383 overflow=25 rendered=2026-12-01 kg.py=1.1.0 -->

## Entry points
- `CoachingHome.tsx` — older Coaching home (new UI uses newui/coaching/CoachingMain)
- `LessonPage.tsx` — one coached lesson page; tests: `cd portal && npx vitest run src/portal/components/coaching` (vitest.config.ts, jsdom)
<!-- read: map-read-niete-portal 2026-10-29 -->

## Children (generated)
| path | purpose |
|---|---|
| `coach/` | → (no door; 2 files) |
| `LibraryPicker*` | 3 files; most used `LibraryPicker.tsx`: bd-5rz1v: "From our library" lesson-plan chooser: recent plans, then grade, subject, chapter, lesson |
| `BottomSheet.tsx` | bd-5rz1v: sheet rising from screen bottom for one decision (Finish recording?, Add lesson plan) |
| `CoachingHome.tsx` | Older teacher Coaching home: send-a-lesson entry, lesson list, needs-answer banner, live-moves eligibility |
| `Obs612Block.tsx` | (unmapped) |
| `BottomSheet.test.tsx` | bd-5rz1v.8: BottomSheet carries role=dialog data-state=open so Android Back closes it first |
| … | 13 more → `CLAUDE.index.md` |

## Who reads this (generated)
- `BottomSheet.tsx` ← imported by `portal/src/portal/lib/recordingSession.tsx:2:5cee5b11` · `portal/src/portal/pages/LeaderObserveDraft.tsx:6:5cee5b11` (+3)
- `CoachingHome.tsx` ← imported by `portal/src/portal/newui/coaching/CoachingMain.tsx:5:834bd6a7` · `portal/src/portal/newui/coaching/useSendFlow.ts:3:834bd6a7` (+2)
- `LibraryPicker.tsx` ← imported by `portal/src/portal/coach/pages/CoachCheckSend.tsx:21:21554af0` · `portal/src/portal/coach/pages/RecordPlanButton.tsx:8:21554af0` (+2)
- `Obs612Block.tsx` ← imported by `portal/src/portal/coach/card/SessionReportPage.tsx:14:68561ebd` · `portal/src/portal/coach/pages/CoachObservation.tsx:27:68561ebd` (+1)
- … 8 more → `CLAUDE.index.md`

## Never (human)
- Overlays must be role=dialog data-state=open so the Back key closes them first (BottomSheet.tsx:28, bd-5rz1v.8)
<!-- read: map-read-niete-portal 2026-10-29 -->

## Tests (generated)
- `portal/src/portal/components/coaching/BottomSheet.test.tsx` (BottomSheet.tsx)
- `portal/src/portal/components/coaching/CoachingHome.live.test.tsx` (CoachingHome.tsx)
- … 6 more → `CLAUDE.index.md`

## Related (generated)
- docs: `portal/CLAUDE.md`?
