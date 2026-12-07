# training — Tests teacher training: levels, quizzes, exams, certificates, I-SAPS and portal routes
Full index: `CLAUDE.index.md`

<!-- kg:meta repo=NIETE-Rumi dir=tests/training kg=577888784ae1 gen=3c1f690d0f99 overflow=92 rendered=2026-12-07 kg.py=1.1.0 -->

## Entry points
- `portal-grand-quiz.test.js` — portal level-exam endpoints; `quiz-delivery` tests list WhatsApp side
- `certificate-service.test.js` — shared certificate issuance (bot and portal)
- Root jest over bot/ code; run from repo root: `node tests/run.js tests/training --maxWorkers=2`
<!-- read: map-read-niete-portal 2026-10-29 -->

## Children (generated)
| path | purpose |
|---|---|
| `bd-arghnv-3-blank-stem-never-served.test.js` | (unmapped) |
| `web*` | 3 files; most used `web-training-link.test.js`: Pins opening Training sending the training_open_v1 web-link template when web_training_enabled allows the teacher |
| `isaps*` | 11 files; most used `isaps-golive-gates.test.js`: bd-vej4h: I-SAPS go-live gates: open modules, per-module unit chaining, module exam waits for its units |
| `quiz*` | 6 files; most used `quiz-multi-select-flow.test.js`: bd-2501: multi-answer quiz questions go out as a Flow CheckboxGroup (token has attempt and index); single stays a list |
| `bd-hrurui-crq-resweep.test.js` | (unmapped) |
| `bd-r2uzg1-18-1-isaps-high-only.test.js` | (unmapped) |
| `bd-r2uzg1-10-one-level-number.test.js` | (unmapped) |
| `bd-w2daa-8-fewer-bubbles.test.js` | bd-w2daa.8: Teacher Training merges verdict and next question into fewer billed WhatsApp sends, same words |
| `capstone*` | 4 files; most used `capstone-reachable.test.js`: bd-2472/2473/2474: the capstone is offered after the last quizzed module of a Beacon House level; no dead end |
| … | 137 more → `CLAUDE.index.md` |

## Who reads this (generated)
- (none)

## Never (human)
- A module quick-check or diagnostic must not certify a level (level-passed-requires-grand-attempt.test.js:2)
- One certificate per (user, level) (certificate-one-per-level.test.js:2)
<!-- read: map-read-niete-portal 2026-10-29 -->

## Tests (generated)
- (none)

## Related (generated)
- docs: `bot/shared/services/training/CLAUDE.md`? · `docs/reports/bug131-phase2-portal-quiz-ui.md`? · `docs/reports/bug131-phase3-grand-quiz.md`? · `docs/reports/bug131-phase4-media-complete.md`? · `tests/BASELINE.md`? · `tests/CLAUDE.md`?
