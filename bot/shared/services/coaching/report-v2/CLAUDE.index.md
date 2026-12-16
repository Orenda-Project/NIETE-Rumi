# report-v2 — full index (generated)

<!-- kg:index repo=NIETE-Rumi dir=bot/shared/services/coaching/report-v2 -->
Every row the door could not hold, ungrouped. Not auto-loaded; same hop as `CLAUDE.md`.

## Children (all, generated)
| path | purpose |
|---|---|
| `focus-report/` | (no description yet) → `focus-report/CLAUDE.md` |
| `score-adapters/` | One score adapter per framework, turning analysis into scorecard groups → `score-adapters/CLAUDE.md` |
| `classroom-photo-vm.js` | Downloads up to 2 teacher photos as base64 data URIs for the hero report strip; broken photos skipped (bd-pv2tl) |
| `hero-report.service.js` | Hero report pipeline: score adapter, narrative, commitment action, trend, template, image render to PNG plus caption |
| `hero-report.style.js` | Hero template data: brand palettes (incl. NIETE green/navy), marks words and per-language chrome copy |
| `hero-report.template.js` | Builds the hero report HTML (score header, scorecard, moment, horizon, trend) with embedded fonts for en/sw/ur |
| `lesson-mismatch-note.js` | (unmapped) |
| `narrative-store.js` | Read-merge-writes hero narrative into analysis_data.report_narrative for the app report page (bd-fmf24g.10) |
| `narrative.service.js` | LLM celebration-narrative pass (headline, moments, strength, horizon, section whys) over transcript and scores |
| `obs612-report.js` | (unmapped) |
| `observe2-horizon.js` | Pins an /observe2 report's growth area to the coach's "Work on first" pick instead of the lowest section |
| `photo-note.js` | Builds one caption per framed classroom photo from the first clause of its own vision description (bd-1mcpe) |
| `report-language.js` | Decides the hero report language, refusing STT labels not offered by the deployment (bd-gipr1) |
| `report-title.js` | (unmapped) |
| `score-adapter.service.js` | Normalises any framework's analysis_data into one ScoreViewModel for the hero renderer |
| `slim-card.template.js` | HTML for the slim WhatsApp report image groups C/D get: header score, wells, try-one-thing box (bd-v0toag.57) |
| `uptake-line.js` | Builds the report's "Last time we asked" block, shared by the image and the portal report page (bd-z3cadk) |

## Who reads this (all, generated)
- `classroom-photo-vm.js` ← imported by `bot/shared/services/coaching/report-v2/hero-report.service.js:18:7b84ecf3`
- `hero-report.service.js` ← imported by `bot/shared/services/coaching/report-renderers/renderer-registry.js:48:35f8be35` · `bot/shared/services/observe/observe-send.service.js:1213:6179311a`
- `hero-report.style.js` ← imported by `bot/shared/services/coaching/report-v2/focus-report/template.v1.js:13:d882e59c` · `bot/shared/services/coaching/report-v2/hero-report.template.js:37:bd02679c` · `bot/shared/services/coaching/report-v2/obs612-report.js:31:79ad1bed` · `bot/shared/services/coaching/report-v2/uptake-line.js:11:39daee76`
- `hero-report.template.js` ← imported by `bot/shared/services/coaching/video-reco/card-image.js:15:d7d80ec3` · `scripts/render-sample-report.js:25:cabfbec2` · `bot/shared/services/coaching/report-v2/focus-report/template.v1.js:12:6c16bc25` · `bot/shared/services/coaching/report-v2/hero-report.service.js:14:1db96725` (+2: `python3 kg/kg.py who-reads hero-report.template.js`)
- `lesson-mismatch-note.js` ← imported by `dashboard/services/coaching-report-view.js:14:55e3623e` · `bot/shared/services/coaching/report-v2/hero-report.service.js:288:b9e12e57`
- `narrative-store.js` ← imported by `bot/shared/services/coaching/report-generator.service.js:36:1abad5bc` · `bot/shared/services/observe/observe-send.service.js:1242:8c5f075b`
- `narrative.service.js` ← imported by `bot/shared/services/coaching/coaching-card/commitment-card.service.js:42:9c2bae23` · `bot/shared/services/remark/remark-narrative.service.js:42:809c80c5` · `bot/shared/services/coaching/report-v2/focus-report/index.js:32:27e1c828` · `bot/shared/services/coaching/report-v2/hero-report.service.js:13:47a90ca2` (+1: `python3 kg/kg.py who-reads narrative.service.js`)
- `obs612-report.js` ← imported by `bot/shared/services/coaching/report-v2/hero-report.service.js:227:2b4bde23`
- `observe2-horizon.js` ← imported by `bot/shared/services/coaching/report-v2/hero-report.service.js:23:ee435e99`
- `photo-note.js` ← imported by `bot/shared/services/coaching/report-v2/hero-report.service.js:19:21e3d3bd`
- `report-language.js` ← imported by `bot/shared/services/coaching/coaching-breakdown.service.js:30:53277c45` · `bot/shared/services/coaching/report-generator.service.js:1076:53277c45` · `bot/shared/services/coaching/report-v2/hero-report.service.js:20:e35c272d`
- `report-title.js` ← imported by `bot/shared/services/observe/observe-teacher-caption.js:12:41b8823e` · `bot/shared/services/coaching/report-v2/hero-report.service.js:27:08d57437` · `bot/shared/services/coaching/report-v2/obs612-report.js:454:45c7a965`
- `score-adapter.service.js` ← imported by `bot/shared/services/coaching/coaching-breakdown.service.js:29:c8558feb` · `bot/shared/services/coaching/report-v2/hero-report.service.js:12:30c9abce`
- `slim-card.template.js` ← imported by `bot/shared/services/coaching/report-v2/hero-report.service.js:15:164aea42`
- `uptake-line.js` ← imported by `dashboard/services/report-extras.js:13:be57ffc1` · `bot/shared/services/coaching/report-v2/hero-report.service.js:83:f3bbdf75`
- column `coaching_sessions.analysis_data` (written by `narrative-store.js`) ← read by `bot/shared/calls/call-context.repo.js:64:24fe63d9` · `bot/shared/calls/call-tools.repo.js:58:c286009d` · `bot/shared/routes/observe2-check-endpoint.js:346:ed6f6cd9` · `bot/shared/routes/transcript-quiz-flow-endpoint.js:286:4fa90499` (+38: `python3 kg/kg.py who-reads coaching_sessions.analysis_data`)
- table `coaching_sessions` whole row (`*`) (written by `narrative-store.js`) ← read by `bot/shared/handlers/text-message.handler.js:1996:d2b02c3e`? · `bot/shared/handlers/voice-message.handler.js:770:d2b02c3e`? · `bot/shared/routes/observe-mewaka-endpoint.js:170:d2b02c3e`? · `bot/shared/services/coaching-orchestrator.service.js:226:d2b02c3e`? (+6: `python3 kg/kg.py who-reads coaching_sessions`)
- table `coaching_sessions` (written by `narrative-store.js`) ← read by `bot/scripts/fico17-v6-replay.js:87:0a1853f5`? · `bot/scripts/quiz/backfill-quiz-lesson-links.js:76:0b673d4d`? · `bot/shared/calls/call-context.repo.js:63:5911672a`? · `bot/shared/calls/call-tools.repo.js:56:4a173bcd`? (+107: `python3 kg/kg.py who-reads coaching_sessions`)

## Tests (all, generated)
- `classroom-photo-vm.js` ← `tests/coaching/bd-1mcpe-per-photo-captions.test.js` · `tests/coaching/bd-b3pop-report-photo-strip.test.js` · `tests/coaching/bd-pv2tl-classroom-photo-vm.test.js`
- `hero-report.service.js` ← `bot/tests/observe/bd-dy7hs-one-language-owner.test.js` · `bot/tests/observe/bd-zpyf0-confirm-names-recipient.test.js` · `bot/tests/observe/observe-send-processor.test.js` · `tests/coaching/bd-1t1wz-hero-why-render.test.js` · `tests/coaching/bd-5lrgh-lp-mismatch-reason.test.js` · `tests/coaching/bd-9h2mm-section-b-not-assessed.test.js` (+23: `python3 kg/kg.py who-reads bot/shared/services/coaching/report-v2/hero-report.service.js`)
- `hero-report.style.js` ← `bot/tests/unit/hero-report-style.test.js` · `tests/portal/bd-z3cadk-report-extras.test.js`
- `hero-report.template.js` ← `bot/tests/coaching/latin-runs-coaching-print.test.js` · `bot/tests/unit/bd-2452-niete-hero-brand.test.js` · `bot/tests/unit/bd-d26qh-bidi-mixed-latin-digit.test.js` · `tests/coaching/bd-1t1wz-hero-why-render.test.js` · `tests/coaching/bd-8s2xb-photo-surfaces.test.js` · `tests/coaching/bd-9h2mm-section-b-not-assessed.test.js` (+16: `python3 kg/kg.py who-reads bot/shared/services/coaching/report-v2/hero-report.template.js`)
- `lesson-mismatch-note.js` ← `tests/observe/bd-r2uzg1.18.2-edit-keeps-lesson-mismatch.test.js`
- `narrative-store.js` ← `tests/coaching/bd-fmf24g.10-report-narrative.test.js` · `tests/coaching/hero-partial-note.test.js`
- `narrative.service.js` ← `tests/coaching/bd-1t1wz-fico-domain-whys.test.js` · `tests/coaching/bd-1t1wz-translit-net.test.js` · `tests/coaching/bd-5lrgh-lp-mismatch-reason.test.js` · `tests/coaching/bd-5lrgh-mismatch-line-only.test.js` · `tests/coaching/bd-9h2mm-section-b-not-assessed.test.js` · `tests/coaching/bd-r2uzg1-18-4-no-devanagari-in-model-text.test.js` (+14: `python3 kg/kg.py who-reads bot/shared/services/coaching/report-v2/narrative.service.js`)
- `obs612-report.js` ← `tests/observe/fico-s-form.test.js` · `tests/observe/fico-s-report-evidence.test.js` · `tests/observe/q184-fico-s-report-section-lines.test.js`
- `observe2-horizon.js` ← `tests/observe2/work-on-coaching-areas.test.js`
- `photo-note.js` ← `tests/coaching/bd-1mcpe-per-photo-captions.test.js` · `tests/coaching/bd-47vud-caption-no-dangling-cut.test.js`
- `report-language.js` ← `tests/coaching/hero-report-language-resolution.test.js`
- `report-title.js` ← `tests/coaching/bd-r2uzg1-23-12-report-source.test.js` · `tests/coaching/q230-report-title-block.test.js`
- `score-adapter.service.js` ← `tests/coaching/bd-1t1wz-fico-bilingual-headings.test.js` · `tests/coaching/bd-5n1a2-overall-pct-zero.test.js` · `tests/coaching/bd-9h2mm-section-b-not-assessed.test.js` · `tests/coaching/fico17-v6-observe-report.test.js` · `tests/coaching/fix-misc-hero-headline.test.js` · `tests/coaching/r2-hero-v6.test.js` (+2: `python3 kg/kg.py who-reads bot/shared/services/coaching/report-v2/score-adapter.service.js`)
- `slim-card.template.js` ← `tests/coaching/bd-r2uzg1-23-12-report-source.test.js` · `tests/coaching/bd-v0toag.57-slim-report.test.js` · `tests/coaching/video-reco/report-image-strip.test.js`
- `uptake-line.js` ← `tests/portal/bd-z3cadk-report-extras.test.js`

## Related (all, generated)
- skills: `coaching`?
- docs: `bot/shared/services/coaching/CLAUDE.md`? · `docs/customization.md`?
