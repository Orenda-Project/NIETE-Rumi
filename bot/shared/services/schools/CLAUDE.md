# schools — School lookup from the schools table and the legacy-migration transforms
Full index: `CLAUDE.index.md`

<!-- kg:meta repo=NIETE-Rumi dir=bot/shared/services/schools kg=290d5e13af1b gen=ebf28abc183b overflow=24 rendered=2026-12-16 kg.py=1.1.0 -->

## Entry points
- `school-resolver.service.js` — user to school via users.school_id
- `school-search.service.js` — registration Flow school picker
<!-- read: map-read-niete-bot 2026-10-29 -->

## Children (generated)
| path | purpose |
|---|---|
| `school*` | 10 files; most used `school-search.service.js`: Searches schools by typed text for the registration Flow school step; only real, non-test rows (bd-x7aprz.2) |

## Who reads this (generated)
- table `users` (written by `school-invite.service.js` (+1)) ← read by `bot/scripts/assessment/backfill-paper-versions.js:158:cbfae632`? · `bot/shared/calls/call-context.repo.js:30:61dfd735`? (+230)
- table `schools` (written by `school-create.service.js` (+1)) ← read by `bot/shared/routes/attendance-marking-endpoint.js:360:e35d029b`? · `bot/shared/routes/roster-flow-endpoint.js:205:bb7c64c7`? (+39)
- column `users.region` (written by `school-review.service.js`) ← read by `bot/shared/calls/call-context.repo.js:36:6776a642` · `bot/shared/handlers/flow-response.handler.js:774:6d7fc8d6` (+23)
- column `schools.is_active` (written by `school-review.service.js`) ← read by `bot/shared/services/child-test/app/sa-api.service.js:122:8a2a876b` · `bot/shared/services/quiz/web-quiz-class-round-sampler.js:119:59017c1c` (+3)
- table `users` whole row (`*`) (written by `school-review.service.js`) ← read by `bot/shared/database/bot-helpers.js:33:2ebcf687`? · `bot/shared/database/queries.js:14:77bc023b`? (+3)
- … 12 more → `CLAUDE.index.md`

## Never (human)
- Search returns only existing, non-test schools; a miss is an empty list, never a guess (school-search.service.js:18,96)
<!-- read: map-read-niete-bot 2026-10-29 -->

## Tests (generated)
- `tests/schools/school-test-cohort.test.js` (school-create.service.js, school-invite.service.js, school-search.service.js)
- `tests/schools/school-create.service.test.js` (school-create.service.js, school-search.service.js)
- … 13 more → `CLAUDE.index.md`

## Related (generated)
- skills: `registration`?
- docs: `bot/shared/services/CLAUDE.md`?
