# report-v2 — Hero report: score view model, narrative, templates, PNG image
Full index: `CLAUDE.index.md`

<!-- kg:meta repo=NIETE-Rumi dir=bot/shared/services/coaching/report-v2 kg=99448e2db1c8 gen=bee12303722f overflow=91 rendered=2026-12-16 kg.py=1.1.0 -->

## Entry points
- `hero-report.service.js` — the render pipeline
- `score-adapter.service.js` — normalises any framework's scores
- `narrative.service.js` — LLM celebration copy
<!-- read: map-read-niete-bot 2026-10-29 -->

## Children (generated)
| path | purpose |
|---|---|
| `focus-report/` | (no description yet) → `focus-report/CLAUDE.md` |
| `score-adapters/` | One score adapter per framework, turning analysis into scorecard groups → `score-adapters/CLAUDE.md` |
| `hero*` | 3 files; most used `hero-report.service.js`: Hero report pipeline: score adapter, narrative, commitment action, trend, template, image render to PNG plus caption |
| `narrative.service.js` | LLM celebration-narrative pass (headline, moments, strength, horizon, section whys) over transcript and scores |
| … | 13 more → `CLAUDE.index.md` |

## Who reads this (generated)
- table `coaching_sessions` (written by `narrative-store.js`) ← read by `bot/scripts/fico17-v6-replay.js:87:0a1853f5`? · `bot/scripts/quiz/backfill-quiz-lesson-links.js:76:0b673d4d`? (+109)
- column `coaching_sessions.analysis_data` (written by `narrative-store.js`) ← read by `bot/shared/calls/call-context.repo.js:64:24fe63d9` · `bot/shared/calls/call-tools.repo.js:58:c286009d` (+40)
- table `coaching_sessions` whole row (`*`) (written by `narrative-store.js`) ← read by `bot/shared/handlers/text-message.handler.js:1996:d2b02c3e`? · `bot/shared/handlers/voice-message.handler.js:770:d2b02c3e`? (+8)
- … 15 more → `CLAUDE.index.md`

## Never (human)
- Narrative must stay at analysis_data.report_narrative for the app report page (narrative-store.js, bd-fmf24g.10)
<!-- read: map-read-niete-bot 2026-10-29 -->

## Tests (generated)
- `tests/coaching/bd-9h2mm-section-b-not-assessed.test.js` (hero-report.service.js, hero-report.template.js, narrative.service.js, score-adapter.service.js)
- `tests/coaching/bd-r2uzg1-23-12-report-source.test.js` (hero-report.service.js, hero-report.template.js, report-title.js, slim-card.template.js)
- … 65 more → `CLAUDE.index.md`

## Related (generated)
- skills: `coaching`?
- docs: `bot/shared/services/coaching/CLAUDE.md`? · `docs/customization.md`?
