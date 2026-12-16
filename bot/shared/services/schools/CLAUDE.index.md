# schools — full index (generated)

<!-- kg:index repo=NIETE-Rumi dir=bot/shared/services/schools -->
Every row the door could not hold, ungrouped. Not auto-loaded; same hop as `CLAUDE.md`.

## Children (all, generated)
| path | purpose |
|---|---|
| `school-card-door.js` | Parses /school card [EMIS or name] and picks the school whose page the link opens |
| `school-create.flags.js` | (unmapped) |
| `school-create.service.js` | (unmapped) |
| `school-invite.chat.js` | (unmapped) |
| `school-invite.service.js` | (unmapped) |
| `school-match.js` | (unmapped) |
| `school-migration.transform.js` | Pure transforms for the legacy Postgres to Supabase schools/principals migration, run by scripts/migrate-schools.py |
| `school-resolver.service.js` | Resolves a user's school through the users.school_id to schools FK, with EMIS lookup |
| `school-review.service.js` | (unmapped) |
| `school-search.service.js` | Searches schools by typed text for the registration Flow school step; only real, non-test rows (bd-x7aprz.2) |

## Who reads this (all, generated)
- `school-card-door.js` ← imported by `bot/shared/handlers/text-message.handler.js:246:ea91fd53` · `bot/shared/services/app-redirect.service.js:953:7104e6a8`
- `school-create.flags.js` ← imported by `bot/shared/routes/registration-endpoint.js:99:cc8684c0` · `bot/shared/services/schools/school-invite.chat.js:14:fd62c003`
- `school-create.service.js` ← imported by `bot/shared/routes/registration-endpoint.js:98:1dd34bec`
- `school-invite.chat.js` ← imported by `bot/shared/handlers/flow-response.handler.js:597:14d47150` · `bot/shared/handlers/text-message.handler.js:579:5313046c` · `bot/whatsapp-bot.js:811:c67f026b`
- `school-invite.service.js` ← imported by `bot/shared/routes/registration-endpoint.js:830:9b5ea367` · `bot/shared/services/schools/school-invite.chat.js:15:a088337b`
- `school-match.js` ← imported by `bot/shared/services/schools/school-create.service.js:19:5309482c` · `bot/shared/services/schools/school-search.service.js:25:5309482c`
- `school-resolver.service.js` ← imported by `bot/shared/routes/registration-endpoint.js:47:32923e9e`
- `school-review.service.js` ← imported by `bot/shared/routes/school-review.routes.js:15:2feab5b6`
- `school-search.service.js` ← imported by `bot/shared/routes/registration-endpoint.js:96:85e51c2b` · `bot/shared/services/schools/school-card-door.js:102:cc6600ce` · `bot/shared/services/schools/school-create.service.js:20:0caa2bd5` · `bot/shared/services/schools/school-review.service.js:12:0caa2bd5`
- column `schools.is_active` (written by `school-review.service.js`) ← read by `bot/shared/services/child-test/app/sa-api.service.js:122:8a2a876b` · `bot/shared/services/quiz/web-quiz-class-round-sampler.js:119:59017c1c` · `bot/shared/services/quiz/web-quiz-schools.js:326:efe08994` · `dashboard/services/teacher-region.service.js:34:3a3cf2da` (+1: `python3 kg/kg.py who-reads schools.is_active`)
- column `users.region` (written by `school-review.service.js`) ← read by `bot/shared/calls/call-context.repo.js:36:6776a642` · `bot/shared/handlers/flow-response.handler.js:774:6d7fc8d6` · `bot/shared/routes/flow-endpoint.routes.js:305:8af9b0b9` · `bot/shared/routes/settings-endpoint.js:49:f26864bf` (+21: `python3 kg/kg.py who-reads users.region`)
- table `schools` whole row (`*`) (written by `school-review.service.js`) ← read by `bot/shared/services/observe/observe-school-admin.service.js:362:8d212f91`?
- table `users` whole row (`*`) (written by `school-review.service.js`) ← read by `bot/shared/database/bot-helpers.js:33:2ebcf687`? · `bot/shared/database/queries.js:14:77bc023b`? · `dashboard/database/queries.js:692:7a0c163a`? · `dashboard/routes/portal.routes.js:295:d2b02c3e`? (+1: `python3 kg/kg.py who-reads users`)
- table `schools` (written by `school-create.service.js`, `school-review.service.js`) ← read by `bot/shared/routes/attendance-marking-endpoint.js:360:e35d029b`? · `bot/shared/routes/roster-flow-endpoint.js:205:bb7c64c7`? · `bot/shared/services/attendance-portal.service.js:553:e35d029b`? · `bot/shared/services/attendance-register-delivery.service.js:47:e35d029b`? (+37: `python3 kg/kg.py who-reads schools`)
- table `users` (written by `school-invite.service.js`, `school-review.service.js`) ← read by `bot/scripts/assessment/backfill-paper-versions.js:158:cbfae632`? · `bot/shared/calls/call-context.repo.js:30:61dfd735`? · `bot/shared/calls/call-tools.repo.js:247:774e00e5`? · `bot/shared/database/bot-helpers.js:22:61dfd735`? (+228: `python3 kg/kg.py who-reads users`)
- env `REFERRAL_BOT_NUMBER` read at `bot/shared/services/schools/school-invite.service.js:158:16502b21`
- env `WHATSAPP_BOT_NUMBER` read at `bot/shared/services/schools/school-invite.service.js:158:16502b21`

## Tests (all, generated)
- `school-card-door.js` ← `tests/app-redirect/app-link-coach-school-card.test.js`
- `school-create.flags.js` ← `tests/schools/school-create-flags.test.js`
- `school-create.service.js` ← `tests/schools/school-create.service.test.js` · `tests/schools/school-test-cohort.test.js`
- `school-invite.chat.js` ← `tests/schools/school-invite.chat.test.js`
- `school-invite.service.js` ← `tests/schools/school-invite.service.test.js` · `tests/schools/school-test-cohort.test.js`
- `school-match.js` ← `tests/schools/school-match.test.js`
- `school-migration.transform.js` ← `tests/database/bd-2533-school-migration.test.js`
- `school-resolver.service.js` ← `tests/database/bd-2533-school-resolver.test.js`
- `school-review.service.js` ← `tests/schools/school-review.service.test.js`
- `school-search.service.js` ← `tests/registration/bd-97daxo6-organization-from-region.test.js` · `tests/registration/bd-x7aprz2-registration-v5.test.js` · `tests/registration/bd-x7aprz9-finish-closes-flow.test.js` · `tests/registration/n3-is-this-you-active.test.js` · `tests/registration/n3-is-this-you-endpoint.test.js` · `tests/schools/school-create.service.test.js` (+1: `python3 kg/kg.py who-reads bot/shared/services/schools/school-search.service.js`)

## Related (all, generated)
- skills: `registration`?
- docs: `bot/shared/services/CLAUDE.md`?
