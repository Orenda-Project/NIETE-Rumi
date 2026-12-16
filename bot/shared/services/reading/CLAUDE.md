# reading — Reading assessment: transcript, pronunciation, fluency, comprehension, PDF report
Full index: `CLAUDE.index.md`

<!-- kg:meta repo=NIETE-Rumi dir=bot/shared/services/reading kg=68627a340a3b gen=05cf4eecd5df overflow=28 rendered=2026-12-16 kg.py=1.1.0 -->

## Entry points
- `analysis.service.js` — orchestrates the whole analysis pipeline
- `auto-level-orchestrator.service.js` — ASER-style adaptive levels
- `benchmark.service.js` — thresholds come from config/reading-benchmarks.js
<!-- read: map-read-niete-bot 2026-10-29 -->

## Children (generated)
| path | purpose |
|---|---|
| `analysis.service.js` | Orchestrates the reading-assessment analysis pipeline: Soniox transcript, student segments, pronunciation, fluency,... |
| `comprehension.service.js` | Generates 5 EGRA-style comprehension questions and evaluates bilingual answers against the 3-of-5 benchmark |
| `benchmark.service.js` | Config-driven JS reimplementation of the benchmark SQL RPCs; thresholds live in config/reading-benchmarks.js |
| `passage-generation.service.js` | Generates grade-appropriate reading passages with an LLM, renders passage images with Canvas, uploads to R2, sends... |
| … | 7 more → `CLAUDE.index.md` |

## Who reads this (generated)
- table `reading_assessments` (written by `analysis.service.js` (+2)) ← read by `bot/shared/handlers/flow-response.handler.js:326:4337985e`? · `bot/shared/handlers/text-message.handler.js:1809:4337985e`? (+13)
- column `reading_assessments.status` (written by `analysis.service.js` (+2)) ← read by `bot/shared/handlers/voice-message.handler.js:518:1099729a` · `bot/shared/services/context.service.js:175:a69ef692` (+5)
- table `reading_assessments` whole row (`*`) (written by `analysis.service.js` (+2)) ← read by `bot/shared/handlers/voice-message.handler.js:545:d2b02c3e`? · `bot/shared/services/feature-registration.service.js:152:7a0c163a`? (+4)
- … 26 more → `CLAUDE.index.md`

## Never (human)
_None found in code comments, tests or git log for this directory._
<!-- read: map-read-niete-bot 2026-10-29 -->

## Tests (generated)
- `tests/llm/other-teams-jobs-v106-bd-lk7e3f.32.14.4.test.js` (auto-level-orchestrator.service.js, report.service.js)
- `bot/tests/services/reading/fluency-tokenize-urdu.test.js` (fluency.service.js)
- … 3 more → `CLAUDE.index.md`

## Related (generated)
- skills: `reading-assessment`?
- docs: `bot/shared/services/CLAUDE.md`? · `docs/agent-customization.md`? · `docs/customization.md`?
