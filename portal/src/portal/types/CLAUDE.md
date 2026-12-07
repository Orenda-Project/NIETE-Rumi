# types — Shared TypeScript shapes of portal API answers
Full index: `CLAUDE.index.md`

<!-- kg:meta repo=NIETE-Rumi dir=portal/src/portal/types kg=4d63d2cff87e gen=ef7d5adbbb6a overflow=5 rendered=2026-12-07 kg.py=1.1.0 -->

## Entry points
- `portal.ts` — User, dashboard and coaching types used across the portal
- `childTestSa.ts` — coach Learning assessment shapes; its parse test is the only test
- Run `cd portal && npx vitest run src/portal/types`
<!-- read: map-read-niete-portal 2026-10-29 -->

## Children (generated)
| path | purpose |
|---|---|
| `portal.ts` | Shared portal types: User, dashboard stats, lesson plans, coaching sessions, analysis |
| `childTestSa.ts` | Types of the coach's Learning assessment (SA engine) served under /api/portal/leader/child-test/sa |
| `childTest.ts` | Types of the coach-app child test mirroring the bot's app-api.service (bd-s1oo0.7) |
| `readingAssessment.ts` | Types of reading assessment API answers (ReadingAssessment, Detail, Stats) |
| `childTestSa.parse.test.ts` | Parse check that childTestSa.ts compiles, as type-only files are never bundled |

## Who reads this (generated)
- `portal.ts` ← imported by `portal/src/portal/analytics/BandToggle.tsx:2:9e2fef83` · `portal/src/portal/analytics/Filters.tsx:5:1b25621f` (+62)
- `childTestSa.ts` ← imported by `portal/src/portal/components/assess/AssessOfflineCard.tsx:5:cfeccff9` · `portal/src/portal/components/assess/offlineReady.ts:4:dc0245f2` (+12)
- `childTest.ts` ← imported by `portal/src/portal/components/childTest/BlockRecorder.tsx:3:80210b47` · `portal/src/portal/components/childTest/CheckForm.tsx:3:067da7be` (+4)
- `readingAssessment.ts` ← imported by `portal/src/portal/services/api.ts:10:8f1c6e95` · `portal/src/portal/pages/PortalReadingAssessmentDetail.tsx:6:7a1053dd` (+1)

## Never (human)
- Types mirror what the server returns and add no defaults (childTestSa.ts:2)
<!-- read: map-read-niete-portal 2026-10-29 -->

## Tests (generated)
- `portal/src/portal/analytics/MoawinView.test.tsx` (portal.ts)
- `portal/src/portal/components/childTest/BlockRecorder.test.tsx` (childTest.ts)
- `portal/src/portal/lib/assess/cohortStats.letterLists.test.ts` (childTestSa.ts)
- `portal/src/portal/lib/assess/cohortStats.r28.test.ts` (childTestSa.ts)
- `portal/src/portal/lib/assess/guessFloor.test.ts` (childTestSa.ts)
- … 5 more → `CLAUDE.index.md`

## Related (generated)
- docs: `portal/src/portal/CLAUDE.md`?
