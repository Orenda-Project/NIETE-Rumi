# lib — Renderer support: template, rich text, fonts, overlay, validation, fact lint
Full index: `CLAUDE.index.md`

<!-- kg:meta repo=NIETE-Rumi dir=bot/vendor/lp-v9/lib kg=57f3d09aed4c gen=991f32b0489c overflow=33 rendered=2026-12-16 kg.py=1.1.0 -->

## Entry points
- `template.js` — builds the two-page A4 HTML
- `validate.js` — schema choice by schema_version
- `overlay.js` — Urdu toggle
<!-- read: map-read-niete-bot 2026-10-29 -->

## Children (generated)
| path | purpose |
|---|---|
| `template.js` | Builds the self-contained two-page A4 LP HTML from an lp_doc: sections, chips, cards and layout |
| `validate.js` | Schema validation shared by render, lint and tests; picks the 3.0 or 2.0 schema from schema_version |
| `overlay.js` | Applies the Urdu ur_overlay (JSON-pointer map) and printed label packs to a cloned lp_doc at render time |
| `fonts.js` | Resolves and base64-embeds fonts so rendered LP HTML and PDFs look identical on any machine |
| `rich.js` | Inline text pipeline for lp_doc strings: bold, KaTeX math and mhchem into HTML |
| `religious_facts.js` | Three mechanical lint checks on how plans name and classify surahs, e.g. disjoint letters as a surah name (bd-nnd27p) |
| `continuous.js` | Two-page printed layout (teaching page, then teacher-support page) per operator ruling (bd-f01ob v6) |
| … | 6 more → `CLAUDE.index.md` |

## Who reads this (generated)
- `fonts.js` ← imported by `bot/shared/services/quiz/quiz-math.js:205:f7f657cc` · `bot/shared/services/quiz/transcript-quiz-card.js:26:e409cd03` (+3)
- `validate.js` ← imported by `bot/shared/services/lp612-author.service.js:69:8c195dd6` · `bot/shared/services/lp612-edit-repair.js:18:8cfa4499` (+3)
- `overlay.js` ← imported by `bot/shared/services/lp612-author.service.js:72:a6ab6c97` · `bot/vendor/lp-v9/lint_lp.js:49:6395c51e` (+2)
- `rich.js` ← imported by `bot/shared/services/quiz/quiz-math.js:179:991497b6` · `bot/vendor/lp-v9/lint_lp.js:50:e778133a` (+2)
- … 8 more → `CLAUDE.index.md`

## Never (human)
- Embed fonts as base64 so PDFs match on any machine (fonts.js:4)
<!-- read: map-read-niete-bot 2026-10-29 -->

## Tests (generated)
- `tests/lp612/fbise-slo-chips.test.js` (overlay.js, template.js, validate.js)
- `tests/lp612/bidi-caps.test.js` (rich.js, template.js)
- … 19 more → `CLAUDE.index.md`

## Related (generated)
- docs: `bot/vendor/lp-v9/CLAUDE.md`? · `bot/vendor/lp-v9/SYNC.md`?
