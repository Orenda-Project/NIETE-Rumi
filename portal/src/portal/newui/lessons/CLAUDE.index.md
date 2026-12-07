# lessons — full index (generated)

<!-- kg:index repo=NIETE-Rumi dir=portal/src/portal/newui/lessons -->
Every row the door could not hold, ungrouped. Not auto-loaded; same hop as `CLAUDE.md`.

## Children (all, generated)
| path | purpose |
|---|---|
| `LessonPlanPages.tsx` | New-UI Lesson Plans pages: chapters and lessons lists for the chosen grade and subject |
| `LoadStatus.tsx` | Loading spinner Hero, "Not loaded" with Try again, or "Nothing yet" for a lesson-plans load state |
| `NewLessonPlans.test.tsx` | bd-5rz1v.14/bd-k23p38: new Lesson Plans flow for grades 1-12, main page and Recent last 10 |
| `NewLessonPlans.tsx` | New-UI Lesson Plans main page and router for the grade, subject, chapter, lesson flow (bd-5rz1v.14) |
| `RecentPlans.tsx` | bd-k23p38: Recent section (last 10 plans) on the new Lesson Plans main page |
| `gbOnRequest.test.tsx` | (unmapped) |
| `lessonPlansApi.lang.test.ts` | bd-fmf24g.3: a grades 6-12 plan held in Urdu reopens in Urdu; browsing still asks English |
| `lessonPlansApi.test.ts` | bd-5rz1v.14: one lesson-plans client merges grades 1-5 catalogue and 6-12 lanes |
| `lessonPlansApi.ts` | bd-5rz1v.14: single client for lesson plans grades 1-12, hiding the /curriculum catalogue vs 6-12 services |
| `lp612Urdu.test.ts` | (unmapped) |
| `lp612Urdu.ts` | (unmapped) |
| `shared.ts` | Lesson Plans screens' shared path constant, View types and helpers |

## Who reads this (all, generated)
- `LessonPlanPages.tsx` ← imported by `portal/src/portal/newui/lessons/NewLessonPlans.tsx:18:3378c26b`
- `LoadStatus.tsx` ← imported by `portal/src/portal/newui/lessons/LessonPlanPages.tsx:22:45665a4c` · `portal/src/portal/newui/lessons/NewLessonPlans.tsx:17:45665a4c`
- `NewLessonPlans.tsx` ← imported by `portal/src/portal/pages/PortalCurriculum.tsx:51:4a89704d`
- `RecentPlans.tsx` ← imported by `portal/src/portal/newui/lessons/NewLessonPlans.tsx:15:0fc662c2`
- `lessonPlansApi.ts` ← imported by `portal/src/portal/coach/observe/lessonClass.tsx:4:1a1a4623` · `portal/src/portal/coach/pages/CoachCheckSend.tsx:7:1a1a4623` · `portal/src/portal/teacher/coaching/NewObservation.tsx:33:0f0b92bd` · `portal/src/portal/teacher/coaching/libraryPick.ts:2:d4185e0b` (+15: `python3 kg/kg.py who-reads lessonPlansApi.ts`)
- `lp612Urdu.ts` ← imported by `portal/src/portal/newui/lessons/LessonPlanPages.tsx:23:2f3cb0dd`
- `shared.ts` ← imported by `portal/src/portal/coach/disagreements/DisagreementCard.tsx:4:e5dbc0df` · `portal/src/portal/coach/disagreements/DisagreementsPage.tsx:6:e5dbc0df` · `portal/src/portal/coach/pages/CoachReports.tsx:9:e5dbc0df` · `portal/src/portal/fln/FlnBandBody.tsx:31:d7deee28` (+40: `python3 kg/kg.py who-reads shared.ts`)

## Tests (all, generated)
- `NewLessonPlans.tsx` ← `portal/src/portal/newui/lessons/NewLessonPlans.test.tsx`
- `lessonPlansApi.ts` ← `portal/src/portal/coach/pages/CoachCheckSend.noBook.test.tsx` · `portal/src/portal/coach/pages/CoachCheckSend.picker40.test.tsx` · `portal/src/portal/fln/tests/fln-ab-isolation.client.test.ts` · `portal/src/portal/fln/tests/golden.flagOff.test.tsx` · `portal/src/portal/fln/tests/hiddenBand.page.test.tsx` · `portal/src/portal/fln/tests/onePicker.page.test.tsx` (+37: `python3 kg/kg.py who-reads portal/src/portal/newui/lessons/lessonPlansApi.ts`)
- `lp612Urdu.ts` ← `portal/src/portal/newui/lessons/lp612Urdu.test.ts`

## Related (all, generated)
- docs: `portal/src/portal/newui/DESIGN.md`?
