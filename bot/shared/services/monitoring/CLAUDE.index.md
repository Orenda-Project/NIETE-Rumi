# monitoring — full index (generated)

<!-- kg:index repo=NIETE-Rumi dir=bot/shared/services/monitoring -->
Every row the door could not hold, ungrouped. Not auto-loaded; same hop as `CLAUDE.md`.

## Children (all, generated)
| path | purpose |
|---|---|
| `lesson-plan-health.service.js` | Hourly lesson-plan health summary over lesson_plan_requests, alerting a person when a path is unhealthy |
| `prod-incident-watch.service.js` | (unmapped) |
| `quiz-funnel-watch.service.js` | Quiz funnel watcher sending the operator one Slack DM stream with chronic-family de-duplication |
| `web-quiz-voice-watch.service.js` | (unmapped) |

## Who reads this (all, generated)
- `lesson-plan-health.service.js` ← imported by `bot/shared/routes/internal-api.routes.js:1485:02e8fa18` · `bot/workers/sqs-worker.js:1949:972f943e`
- `prod-incident-watch.service.js` ← imported by `bot/workers/sqs-worker.js:1830:7723305a` · `bot/scripts/prod-incident-watch.js:176:60d1b23c`
- `quiz-funnel-watch.service.js` ← imported by `bot/scripts/quiz-funnel-watch.js:59:ba7c8c89` · `bot/shared/services/ab-tracker/ab-tracker-rollup.service.js:158:02370cee` · `bot/shared/services/coaching/recording-repair/damaged-audio.js:205:961b4dd1` · `bot/shared/services/feedback/app-feedback.service.js:57:721f36ff` (+7: `python3 kg/kg.py who-reads quiz-funnel-watch.service.js`)
- `web-quiz-voice-watch.service.js` ← imported by `bot/workers/web-quiz-voice-watch-schedule.js:15:b69a8ddc`
- env `LP_HEALTH_LINK_CHECK` read at `bot/shared/services/monitoring/lesson-plan-health.service.js:411:366f7e41`

## Tests (all, generated)
- `lesson-plan-health.service.js` ← `tests/lesson-plan-lifecycle/health-check.test.js` · `tests/lesson-plan-lifecycle/health-tick-cadence.test.js`
- `quiz-funnel-watch.service.js` ← `tests/quiz/quiz-funnel-watch-evening-round.test.js` · `tests/quiz/quiz-funnel-watch-owed.test.js` · `tests/quiz/quiz-funnel-watch.test.js`
- `web-quiz-voice-watch.service.js` ← `bot/tests/qfix-voice/web-quiz-voice-watch.test.js`

## Related (all, generated)
- docs: `bot/shared/services/CLAUDE.md`? · `docs/monitoring.md`? · `docs/quiz-telemetry.md`?
