# `bot/vendor/lp-v9` — what this is, where it came from, and how to re-vendor it

This directory is a **vendored copy** of the grades 6–12 lesson-plan pipeline (`lp_v9`): the
authoring brief, the two `lp_doc` JSON schemas, the deterministic lint that is the gate of
record, the HTML→PDF renderer, its support library, the diagram-as-code engine and the four
embeddable font faces.

It is **not** an npm dependency and **not** a git submodule. It is a copy, taken by hand, and
the copy has **deliberate divergences** from upstream — every one of them is listed in §3. The
rule that keeps this honest: *if you change a vendored file for any reason other than a straight
re-vendor, the change gets an entry in §3 and a `VENDOR DIVERGENCE` comment at the site.*

---

## 1 · Upstream source

The pipeline lives in the operator workspace, inside the `curriculum-baked-lesson-plans` skill,
outside this repo and not in this repo's git history:

```
<workspace>/.claude/skills/curriculum-baked-lesson-plans/scripts/
```

| Vendored here | Upstream path (relative to that `scripts/` dir) |
|---|---|
| `lint_lp.js` | `lp_html/lint_lp.js` |
| `visual_check.js` | `lp_html/visual_check.js` |
| `render_lp.js` | `lp_html/render_lp.js` |
| `lib/*.js`, `lib/clean_figure.py` | `lp_html/lib/` |
| `schema/lp_doc.schema.json` | `lp_html/schema/lp_doc.schema.json` (v3.0 — current) |
| `schema/lp_doc.v2.schema.json` | `lp_html/schema/lp_doc.v2.schema.json` (v2.0 — frozen) |
| `diagrams/index.js`, `diagrams/lib/*.js`, `diagrams/types/*.js`, `diagrams/types_manifest.json`, `diagrams/assets/*` | `lp_html/diagrams/` |
| `brief_author_v3.md` | `lp_author/brief_author_v3.md` |
| `brief_author_v3_flash_{maths,sci,prose}.md` | `lp_author/brief_author_v3_flash_{maths,sci,prose}.md` |
| `fonts/Inter-{Regular,SemiBold,Bold}.ttf` | workspace `06_Logs & Misc/Reports/Active/Tanzania Expansion/02_Coaching_MEWAKA/mewaka-sample-report/` |
| `fonts/NotoNastaliqUrdu.ttf` | workspace `02_Main Rumi Bot/fonts/` |

> **Divergence-local edit 2026-09-13 (bd-mn5tt): `visual_check.js` — `DIAGRAM_TYPES` and `CANON`
> gain the early-years eight.** NOT a re-vendor: nothing was copied from upstream, and
> `lp_author/visual_check.py` upstream does not yet carry these entries, so the "change one, change
> both" parity this table asserts for `visual_check.js` is **temporarily one-sided in the vendored
> copy's favour**. Push the same eight families up when the authoring lane next re-syncs; until
> then the 62-document parity replay will differ on any document carrying a grade 1-5 figure, and
> the vendored copy is the correct half.
>
> **What changed.** `clock`, `compare_size`, `count_frame`, `count_objects`, `match`, `money`,
> `pattern` and `word_blank` — plus their 24 aliases — are now legal to V5, with the matching
> `CANON` alias→family rows every other family already had.
>
> **Why.** The eight landed in `diagrams/types_manifest.json` with the grade 1-5 picture question
> (`0cb5ab39`, the quiz lane) and reached this table never. The manifest's own `$comment` says
> anything consuming the type list checks itself against that file; V5 was the consumer that did
> not. Until this edit the checker **rejected as an unknown type a figure the engine draws
> happily** — a hard fail on a document that is not wrong. `tests/lp612/visual-contract.test.js`
> asserts the two rosters equal in both directions and was red on exactly this.
>
> **What this is NOT.** It is not the 6-12 author roster widening. V5 accepts; it does not
> re-litigate the grade. That is the rule `bot/shared/services/quiz/transcript-quiz-figure.js`
> already states — its `ALLOWED_TYPES` carries all 28 while its author-facing `CORE_TYPES` carries
> the 6-12 twenty — and the four `brief_author_v3*.md` files here stay on the 6-12 twenty
> accordingly (guarded by `tests/lp612/brief-field-coverage.test.js`). A grade 9 chemistry quiz has
> no use for a ten-frame, and eight unreachable shapes in the brief cost tokens on every author
> call.

> **Partial re-vendor 2026-09-06 (bd-mg9c7.49, TQ-R4 lane D): `diagrams/types/fraction_bar.js`
> and `diagrams/types_manifest.json` (the `fraction_bar` entry only).** Fixed upstream first
> (`.claude/skills/curriculum-baked-lesson-plans/scripts/lp_html/diagrams/`), then copied
> byte-for-byte; `diff` against the upstream copy is empty for both files. **No new §3
> divergence.**
>
> **What changed.** `fraction_bar` gains a third mode, `model: "circle"` — n equal sectors of a
> disc, k shaded, same `bars[].parts`/`shaded`/`label`/`value`/`color` tokens the bar modes already
> use (`shadedSet()` is reused verbatim). Sectors start at 12 o'clock and sweep clockwise (`en`) or
> anticlockwise (`ur`); every circle in one spec shares one radius, the bar mode's shared-width rule
> carried into a disc; `parts: 1` draws a whole disc with no radius line; a label and the k/n
> readout sit centred under each circle. Why: a teacher taught proper fractions with a roti — a
> circle cut into four, one part shaded — and the engine only had bars, so the delivered picture was
> a four-part bar with the word "circle" written beside it to paper over the mismatch.
> `types_manifest.json`'s `fraction_bar` entry gains the mode in its `for` line and a `limits` line
> naming all three modes.
>
> Tests: `tests/quiz/transcript-quiz-figure-circle.test.js` (new, root suite), through the quiz
> lane's own `renderFigureSvg` entry point rather than the engine directly, so a red run proves the
> **vendored** copy is what changed. Red confirmed by temporarily restoring the pre-patch vendored
> file and re-running (3 of 7 assertions fail — the circle-specific ones; the other 4 pass
> trivially because an unrecognised `model` falls through to the ordinary bar render, which is
> itself evidence the fallback is silent rather than a hard error). Green after re-applying the
> patch. `checkOverlaps` and `checkDegenerate` are both asserted zero-rows on every circle case.
>
> **Not touched**: `bot/shared/services/quiz/` (another lane's files at the time of this change).

> **Partial re-vendor 2026-09-05 (bd-vnyuw + bd-c3le6): `lint_lp.js`, `render_lp.js` and
> `lib/template.js`.** Fixed upstream first, in both homes, and the SAME patch applied to each
> rather than the file overwritten (`render_lp.js` and `lib/template.js` carry pre-existing
> divergences — see §3 — and `lint_lp.js` still carries upstream's 21-line BUDGET-policy header
> that this copy does not, exactly as the bd-gel97 note below records). **No new §3 divergence:
> the three added regions are byte-identical in both homes.** A fourth file is upstream-only:
> `lp_author/author_lp.py` carried the identical language directive and is fixed there too.
>
> **bd-vnyuw — the Urdu toggle had never once fired.** Measured on the staging ledger: of the
> nine English-medium books ever requested in Urdu, ALL SIX that reached `ready` carry
> `overlay_dropped = true`. Every one. A teacher who chose «اردو» received an English lesson under
> Urdu headings, silently, with no error at any layer.
>
> The cause was two prompts in one call giving opposite orders. The SYSTEM prompt
> (`brief_author_v3.md` §7b, §7c.7) says of an English-medium book *"Then add an `ur_overlay` …
> overlay EVERY instruction string you are allowed to"*. The USER prompt — `languageDirective`
> in `lp612-author.service.js` here, `author_lp.py:827` upstream — said *"the Urdu toggle is built
> by a separate pass over the finished document. Do NOT emit ur_overlay yourself."* **That separate
> pass does not exist in either home.** A repo-wide grep for `ur_overlay` finds only readers:
> `applyOverlay`, `lint`, `visual_check`, and `sanitizeOverlay`, which can only DROP one. So the
> document never had a toggle, the renderer had nothing to apply, and every such render came back
> dropped.
>
> | file | what changed |
> |---|---|
> | `lint_lp.js` | new exported `overlayDefects(doc, lang)` + `overlayDefects.targets(doc)`, and one wiring line at §13b. One blocking code: **`OVERLAY_MISSING`** — an Urdu render of an EN-medium book whose `ur_overlay` covers fewer than half the overlayable instruction strings. `lint()` now reads `opts.lang`, the language THE TEACHER ASKED FOR: the document cannot state it (an EN-medium book authored in English looks identical either way), which is exactly why this was invisible to every gate for the whole life of the lane. |
>
> It is a lint fail, not a render refusal, on purpose: a defect the revision ladder is handed gets
> repaired next round; a refusal throws away a finished lesson, which is the failure this whole
> lane has been unpicking.
>
> **bd-zle0u, hours later — `OVERLAY_MISSING` GAINED A SWITCH, because the fix above was right
> about the diagnosis and wrong about the layer.** Handing the defect to the revision ladder made
> the model re-emit the whole overlay alongside the whole document on EVERY round: measured on the
> 2026-09-05 staging re-run, 18–21k completion tokens for the three Urdu cells against 9–14k for
> the two English ones, roughly **+7,000 output tokens per round**. Five rounds of that does not
> fit the author timeout, and all three cells came back `AUTHOR_TIMEOUT` — a teacher who chose
> «اردو» now waited fourteen minutes and received NOTHING, where the original bug at least gave
> her an English lesson. Strictly worse, and live.
>
> The overlay therefore moves OUT of the ladder and into its own pass over the ACCEPTED document
> — one ~7k call instead of five, which is the "separate pass over the finished document" the
> deleted directive always claimed existed. Same patch in both homes, no new §3 divergence:
>
> | file | what changed |
> |---|---|
> | `lint_lp.js` | `overlayDefects(doc, lang, opts)` takes `opts.expected`; `lint()` reads `opts.overlayExpected` (default **true**, so every existing caller is unchanged) and passes it through. The authoring ladder passes `false` — it is not the caller writing the overlay — and the overlay pass passes `true` to check its own output. The gate is not weakened; it is asked of the caller that can satisfy it in one step. |
>
> **bd-c3le6 — three lessons discarded for 3px, 9px and 11px.** All three had `overflowingSections`
> EMPTY: no `data-sec` element past the page's inner bottom edge, so no lesson content was clipped.
> The only thing over the line was the FOOTER. Two measured causes, both found by rendering the
> three failing documents rather than by reading the code:
>
> | file | what changed |
> |---|---|
> | `lib/template.js` | `.mats` REMOVED from `body.measuring{ margin-top:0 }`. That rule was written on the belief that `.mats` carries `margin-top:auto` the way `.foot` does; it never has — its only margin-top is the `sp-4` spacing class, 16px. Releasing it cancelled a real 16px the live layout charges, so the packer believed the materials strip was 16px shorter than it prints. Measured on d10's t6: **+16 on that one atom, 0 on the other fifteen.** |
> | `render_lp.js` | new exported `absorbPlan(pages, maxPx)` + an in-page `ABSORB` pass between the probe and the print, and `overflow_absorbed` / `overflow_absorb_max_px` on the report. A page whose overflow is **≤ 12px AND has no section over the line** has that many pixels taken out of its own bottom whitespace, and is then RE-PROBED — the re-probe, not the plan, decides. 12 is not a tolerance chosen to fit the failures: it is `.pad`'s 4px bottom padding plus `.foot`'s 8px top padding, the whitespace between the last content pixel and the paper edge, the same number in both languages. `.foot`'s own padding-bottom (1px LTR / 7px RTL) is deliberately not reclaimed — Nastaliq descenders need it. **Clipping still fails at any size.** |
>
> **One half of bd-c3le6 is divergence-local and stays here.** `packAtoms` upstream is still
> GREEDY first-fit; the exact DP packer is §3.7's own divergence and exists only in this copy.
> The DP now takes an `opts.slack` — px a page may be overfilled by, ranked BELOW page count and
> orphans and ABOVE front-loading, so it can only ever REMOVE a page and never buy a fuller one
> — and the renderer passes it the same `OVERFLOW_ABSORB_MAX_PX` the absorber reclaims. The two
> numbers are one constant deliberately: a packer allowed more slack than the absorber can pay
> for would manufacture the very OVERFLOW this exists to stop. **Upstream gets the absorber but
> not the slack**, because there is no DP there to put it in; the absorber alone is the general
> mechanism and the slack is an optimisation inside the divergent packer.
>
> This mattered: fixing `.mats` ALONE pushed d10's teach part from 6 pages to 7, and page 7
> carried the 52px Materials strip and nothing else — a blank page in a teacher's printout,
> because the packer was ELEVEN pixels short while twelve pixels of reclaimable furniture sat
> unused at the bottom of that page. Correct arithmetic that produces a blank page is not a fix.
> With the two composed, d10 renders **6 teach pages with no defect at all** — better than the
> base, which failed it outright.
>
> **Corpus replay — 134 documents** (the 103 bd-gel97 used, plus the 31 lessons the diagram review
> delivered across its two rounds), base vs fixed, same crops, same engine:
> **0 overflows before, 0 after, 0 errors, 0 new OVERFLOW and 0 new PAGE COUNT.** Page count grew
> by one page on **2 of 134** documents — the honest cost of charging the materials margin — and
> neither crossed its cap. Separately, the three documents that actually failed: d15 now renders
> fully clean, d10's 9px is gone (the `.mats` fix alone; teach 6→7 pages, PAGE COUNT only, which
> bd-vjk68 delivers), and d03's 11px is absorbed (`padPx: 4, footPx: 7, unabsorbed: 0`) leaving
> PAGE COUNT only. All three now reach a teacher.

> **Partial re-vendor 2026-09-05 (bd-gel97): `lint_lp.js`, `diagrams/types/graph.js`,
> `diagrams/types_manifest.json`, `brief_author_v3.md` and all three flash briefs.** Fixed
> upstream first, in both upstream homes, and copied byte-for-byte. **No new §3 divergence.**
> `lint_lp.js` is the one exception to "copied": upstream carries a 21-line BUDGET-policy header
> that this copy does not (pre-existing, from the bd-az9t4 re-vendor), so the identical patch was
> applied to each rather than the file being overwritten — `graphDefects` and its wiring are
> byte-identical in both.
>
> **What this closes.** The first gated Physics lesson (`grade_9_physics.c05.p123-124`, board
> figure, `visual_gate_2026-09-04/e2e/page-08.png`) drew a `graph` captioned *"pressure decreases
> as altitude increases"* whose two book values were written `"Mount Everest (8.8 km, 33 kPa)"`
> and `"Boeing 747 (11 km, 23 kPa)"` and **plotted at (33, 8.8) and (23, 11)** — the numbers the
> other way round — on axes carrying **no labels at all**. The visual gate asks *is there a graph*,
> not *is the graph true*: `visual_check.js`'s own docstring says it "cannot tell whether a diagram
> is good, whether its labels are right". Three deterministic gates now cover the mechanical part
> of "is it true", with no LLM call added.
>
> | file | what changed |
> |---|---|
> | `lint_lp.js` | a new `graphDefects(spec, where)` (exported, so a corpus can be replayed against it) and one wiring block after `DIAGRAM_DEGENERATE`. Three codes: **`GRAPH_AXES`** — `xLabel`/`yLabel` are now REQUIRED on every `graph`; **`GRAPH_POINT_ORDER`** — a point label whose stated pair is the plotted pair reversed, or whose number carries the other axis's unit; **`GRAPH_ORIENTATION`** — a point far off the curve's drawn extent whose swap `(y, x)` lands inside it. Not gated on `full`: they read the spec only. The exact thresholds and every silence condition are written down in the roster doc so they are arguable rather than magic. |
> | `diagrams/types/graph.js` | adds an exported `drawnExtent(spec)` — the x/y extent the curves and segments ACTUALLY cover after window clipping, computed with **this file's own sampler and expression sandbox** so the lint measures the same curve the page draws rather than a second implementation of it. Two gallery examples gain the axis labels the rule now requires; the `summary` states the rule. No render-path change. |
> | `diagrams/types_manifest.json` | `xLabel`/`yLabel` moved `optional` → `required`; `minimal_spec` gains them; two `limits` entries state the axis rule and the point-order rule. |
> | `brief_author_v3.md` | §4b.3's two-second test now says a graph is *(x-quantity with unit) → (y-quantity with unit)*; §4b.4's graph entry gains the labels on both copyable specs plus the shipped defect shown as a worked WRONG/right pair. |
> | the three flash briefs | REGENERATED with `build_flash_brief.py`, `--check` re-run green, then copied. |
>
> **The renderer was NOT the bug.** `graph.js` already drew both axis titles when the spec carried
> them (`if (spec.xLabel) …`, `if (spec.yLabel) …` with the rotate transform), and
> `tests/lp612/graph-axes.test.js` now asserts both strings reach the SVG. The lesson shipped
> unlabelled because the spec had no labels and nothing required them.
>
> **Corpus replay, for calibration not celebration.** Over 103 lp_docs on disk (the 62-document
> visual-gate corpus, the 39 card-ceilings documents, the 2 operator/E2E documents): 188 diagrams,
> of which **5** are graphs. All 5 fail `GRAPH_AXES` — the rule did not exist when they were
> authored — and 2 `GRAPH_POINT_ORDER` lines, both the barometer's own points. `GRAPH_ORIENTATION`
> fires nowhere, and there are **no false positives**. 3 documents of 103 gain a blocking defect.

> **Partial re-vendor 2026-09-05 (bd-8lifl): `lint_lp.js`, `lib/template.js`, `brief_author_v3.md`
> and all three flash briefs.** Fixed upstream first and copied byte-for-byte. **No new §3
> divergence.**
>
> Four fixes, from the 2026-09-05 representative diagram batch — 16 lessons, 56 diagrams, and only
> **4 ship-quality before the fixes**. Full evidence in the workspace under
> `FEAT-080 6-12 Lesson Plans/diagram_review_2026-09-05/FIXES.md`:
>
> 1. **§4b.4 stopped contradicting §4b.1** about whether a `textbook_figure` counts toward the ≥2
>    floor. PR #622 changed the checker and §4b.1; §4b.4 still said the opposite, inside the section
>    headed "COPY THESE, do not invent fields". Eight lessons drew something else while the
>    planner's crop sat verified in R2 — one with the Activity heading "LABELLING FIG. 6.9" and four
>    exam marks riding on it.
> 2. **New generated §4b.5** — the complete per-type field list, spliced from
>    `diagrams/types_manifest.json` between `<!-- 4b.5:begin -->` markers by the new upstream
>    `lp_author/build_field_appendix.py`. The hand-written brief named **57 fewer fields than the
>    engine reads**, across 17 of the 20 types; `grid.cellText`, `atom.Z`, `graph.segments`,
>    `dna_helix.rungCount` and `punnett.showRatio` each caused a delivered defect. The drift guard
>    now runs in both directions.
> 3. **New blocking `ATOM_UNKNOWN_ELEMENT`** in `lint_lp.js`. `atom.js`'s table is H–Ca plus
>    Fe/Cu/Zn/Br/I; anything else falls through to Z=1, so a figure titled "WHY THE CHROMIUM ION IS
>    Cr3+" drew a hydrogen atom labelled Cr. The renderer is deliberately unchanged — a throw would
>    turn a repairable defect into a lost lesson.
> 4. **`CROP_MAX_H = 320`** replaces the hard-coded `max-height:200px` on `figure.dg img` in
>    `template.js`. Every SVG already gets a slot computed so its smallest label clears the 13.5 px
>    floor; a raster crop kept a flat clamp on the reasoning that it "has no vector type to crush",
>    which is wrong — its labels are baked pixels and are crushed the same way. Six crops across
>    five lessons were printed too small to read their own labels. Costs paper, not lessons.

> **Partial re-vendor 2026-09-04 (bd-q2jr1): a NEW FILE — `visual_check.js` — plus `lint_lp.js`,
> `brief_author_v3.md` and all three flash briefs.** Fixed upstream first, in both upstream homes,
> and copied byte-for-byte. **No new §3 divergence.**
>
> **What this closes.** `brief_author_v3.md` has told the model, in its system prompt on every
> call since v2, that *"`visual_check.py` runs on the emitted document … and **FAILS** any lesson
> that misses its subject's minimum."* `visual_check.py` was **never vendored here and no runtime
> code referenced it** — `git grep -i visual_check` on `origin/develop` returned 8 hits, all of
> them that sentence inside the four briefs. What actually ran was `lint_lp.js`'s
> `if (full && visuals === 0)`, counting a `latex` or `chem` block as a visual: one typeset
> formula and no picture satisfied it. `author_lp.py:1437–1448` calls that exact rule its
> `except ImportError` fallback and says of it, in the source, *"exactly how they shipped 'bereft'
> of diagrams."* **The serving lane ran the fallback, permanently, for two days and 62 lessons.**
>
> | file | what changed |
> |---|---|
> | `visual_check.js` | **new.** A transliteration of `lp_author/visual_check.py` — same rules V0–V14, same codes, same message strings, asserted string-for-string against the Python over all 62 real documents (0 divergences, before AND after the rule change below). It lives in `lp_html/` upstream, not `lp_author/`, because `lint_lp.js` is what requires it and the two must vendor together. Adds `meetsSubjectMinimum()`, which the Python does not have — it is the REWARD side the author service's acceptance needs, and it is additive. |
> | `lint_lp.js` | one hunk, §14c: on a **v3** document the contract runs and its findings are emitted as `VISUAL: <line>`; the old `visuals === 0` rule still governs the **2.0** corpus, so exactly one authority speaks about visuals per document and 200 migrated documents do not turn red overnight. |
> | `brief_author_v3.md` | §4b.2 rewritten (see below); §4b.4 gains `dna_helix` and `graph`'s `shade`; the `textbook_figure` block's `ref` contract corrected; ten copyable specs de-poisoned. |
> | the three flash briefs | REGENERATED with `build_flash_brief.py` before copying, per the re-vendor obligation two paragraphs down, and `--check` re-run green afterwards. |
>
> **The §4b.2 rule change, and why it is not a straight port.** Porting the Python as-is fixes
> Chemistry, Physics, Maths, English and Pak Studies and does **nothing** for Biology, General
> Science or Computer Science:
> * the Biology row was the single permissive union `{cell, flow, labelled_figure, mindmap,
>   punnett}` — one `flow` satisfies it — which is why Biology posted **zero** V6 failures across
>   the delivered corpus while carrying **zero** labelled structures in 13 diagrams. It is now two
>   groups (a real biological figure AND a process/relations map), which is what the row's own
>   prose always said.
> * **General Science is no longer an alias of Biology.** The 6–8 book is biology and chemistry
>   and physics in one cover, and only 70% of its segments carry a labelled structure in their
>   page-truth; demanding a `cell` of a push-and-pull lesson forces an invented figure.
> * **Computer Science had no row at all**, so V0 fired and `check()` RETURNED — V6–V14 never ran
>   on a CS lesson. Its row is derived from the CS page-truth (702 screenshots, 414 tables, 400
>   charts, 364 labelled devices, **54** flowcharts), not from instinct. Agricultural Education
>   had the same hole and gets the same treatment.
>
> Both rule tables were changed **identically**, and the parity replay was re-run afterwards: 0
> divergences over 62 documents. If they ever drift, the authoring lane and the serving lane are
> gating different documents while quoting the same section number.
>
> Measured on those 62 pre-change documents: 48 → **54** fail, V6 45 → **59**, V0 5 → **1**. That
> number going UP is the expected direction and is **not** a regression — the corpus was authored
> with no gate running, so a stricter rule can only find more in it. The fail count can fall only
> on documents authored WITH the gate on.

> **Upstream cap mirror, 2026-09-04 (bd-09m6a).** The bd-vjk68 raise above was applied to the
> VENDORED tree first. The skill copy has now been brought level in the same change: `MAX_PAGES`,
> `WARN_PAGES`, `MAX_PAGES_UR`, `WARN_PAGES_UR` and their reasoning comments, §8 of
> `brief_author_v3.md`, all four regenerated flash briefs (`build_flash_brief.py --check` clean),
> and the six cap assertions in upstream's `test/run_tests.js` (149/149 green after). The stale
> normative statements in the skill's own docs went with them — the README capacity table and its
> "5+4 is what the code enforces today" lines, `reference/lp_v9_render_pipeline.md`'s two "do not
> state a new cap" notes, and `SKILL.md`'s summary line. **The soft-page-count ladder was NOT
> touched: it lives in `lp612-author.service.js`, not in `lp_html`.** `render_lp.js` is not
> re-copied here — its §3.2/3.3/3.4/3.7 divergences stand and the vendored caps were already right.
>
> **Partial re-vendor 2026-09-04 (bd-09m6a): five `diagrams/types/*.js`, plus the NEW
> `diagrams/types_manifest.json` and `diagrams/assets/`.** Fixed upstream first and copied
> byte-for-byte; the §6 pre-copy diff showed **exactly** these five files and nothing else, so
> `lint_lp.js`, both schemas, `diagrams/index.js` and all of `diagrams/lib/` remain byte-identical
> to upstream and §3 is unchanged — **no new divergence**. Upstream's own suites were run there:
> `test/diagram_roster.js` 137/137 (new), `test/diagram_ports.js` 25/25, `test/run_tests.js`
> 149/149, `test/packing.js` 4/4, and `diagrams/test.js` now **PASSES** at 65 examples / 20 types
> (it had been red on two `labelled_figure` examples for months). `diagram_overlap_gate`'s corpus
> sweep fails on exactly the one already-rejected candidate it failed on before the change.
>
> What changed, and why each one mattered **here** rather than only upstream — three of the five
> are Urdu defects, and NIETE is the deployment that serves Urdu:
>
> * **`circuit.js`** — `linesFor()` hardcoded `ur:false` on the component VALUE line while
>   `svg.text()` sends any Arabic-script string down the tall `foreignObject` path regardless of
>   the caller's `lang`. Layout arithmetic and render path disagreed, so an Urdu value got a
>   Latin-sized slot and landed on its own label. Separately, the 30-unit Urdu advance is shorter
>   than a Nastaliq box (34.45 units), so **any** two stacked Urdu lines overlapped by ~4. Both are
>   `DIAGRAM_OVERLAP`, which is a **hard lint fail** — one Urdu switch value cost the whole lesson.
> * **`molecule.js`** — the canvas already reserved 2.9× height for a Nastaliq name, but the
>   baseline offset was a flat 1.05× and a `foreignObject` box grows UPWARD from it, into the
>   formula's subscript. Same hard fail, same cause class.
> * **`free_body.js`** — the body chip is one string handed to an RTL `foreignObject`, so bidi
>   reordered the trailing Latin run and **`"ڈبہ 5 kg"` printed as `"kg 5 ڈبہ"`** on the page. No
>   gate could see it: the SVG string is correct and the reversal happens in the browser's text
>   layout. Fixed with the LRI…PDI isolate this vendor tree already uses for the resources-line URL
>   (§3.6) and the coaching-corner phone number.
> * **`atom.js`** — `render()` selected the bonding picture on `mode === "dot_cross"` only, so
>   `{"type":"dot_and_cross", …}` reached the module through its OWN registered alias and then
>   silently drew a **Bohr diagram of the first element**. Mode now resolves explicit `mode` → the
>   alias used → default, the order `dna_helix` already uses for its `kind`.
> * **`labelled_figure.js`** — its two gallery examples resolved their image seven levels up, out
>   of the skill and into an operator investigation folder **that does not exist in this repo**, so
>   the vendored copy could only ever render an "image not found" card. The crop is now vendored at
>   `diagrams/assets/fig_1_11_leaf.jpg` and the module resolves it from `__dirname`.
>
> **`diagrams/types_manifest.json` is new and is now part of the vendor contract.** It is the
> machine-readable roster of all 20 kinds — aliases, required and optional fields, a minimal
> renderable spec, known limits — so the `lp_doc` schema enum, the lint and the author brief can
> each be checked against what the renderer actually supports. `tests/lp612/diagram-roster.test.js`
> (31 assertions, red-first against `origin/develop`'s vendored tree) asserts it against the
> **serving** copy: every kind present, every alias resolving through `renderDiagram`, every
> minimal spec rendering, plus a pin on each of the five fixes above. **This partly closes §5's
> first coverage gap** — upstream's suites still do not run here, but the diagram engine now has
> assertions on this side of the copy rather than none.
>
> Prose rendering of the roster, with a render of every type in both languages:
> the skill's `reference/diagram_roster.md`.

> **Partial re-vendor 2026-09-03 (third, night — bd-u6za9): the three FAMILY FLASH BRIEFS,
> byte-for-byte.** `brief_author_v3_flash_{maths,sci,prose}.md` copied from `lp_author/`
> unmodified, verified by SHA-256 against the skill copies at the moment of vendoring:
>
> | file | bytes | sha256 (first 12) |
> |---|---|---|
> | `brief_author_v3_flash_maths.md` | 102,471 | `bb444a1f8ead` |
> | `brief_author_v3_flash_sci.md`   | 102,144 | `9a6b0f862194` |
> | `brief_author_v3_flash_prose.md` | 102,542 | `3c0e3070dd8e` |
>
> Upstream's `build_flash_brief.py --check` reported all four generated briefs up to date against
> `brief_author_v3.md` immediately before the copy, so the flash briefs and the vendored v3 describe
> the same canon. **No `§3` divergence** — these are additions, and nothing already vendored moved.
>
> The GENERIC flash brief (`brief_author_v3_flash.md`) is deliberately NOT vendored: the serving
> lane always resolves a family from `book_stem` (NOT NULL in `niete_lp612_segments`), so the
> family-less variant is unreachable here and vendoring it would be ~100 KB that nothing can load.
>
> **Re-vendor obligation:** these are GENERATED files. When `brief_author_v3.md` changes upstream,
> the flash briefs must be REGENERATED there (`build_flash_brief.py`) before being re-copied —
> copying a stale flash brief beside a fresh v3 silently turns a model comparison into a harness
> comparison, which is the exact drift `--check` exists to catch (§6b of BAKEOFF_ROUND3).

> **Partial re-vendor 2026-09-03 (second, evening): `lib/template.js`, `lib/rich.js`,
> `brief_author_v3.md` byte-for-byte; `render_lp.js` by hunk.** Fixed upstream first (upstream's
> own suites run there: `test/run_tests.js` 149/0 with a new mixed-script bidi section, and the
> other runners green except `diagram_overlap_gate`, red before AND after on the same unrelated
> rejected-sample artefact). What changed, in both homes identically — **no new §3 divergence**:
>
> * **The mixed-script bidi pass** (the 2026-09 staging audit): numeric ranges in RTL prose get
>   LRI…PDI isolates (`lib/rich.js` `setRtlProse`, driven by `buildHtml`); chrome isolates
>   `printed_pages` and the outcome box's Latin citation atoms; sequence/answer arrows flip to
>   `&larr;` under RTL; prose blocks carry `unicode-bidi:plaintext` (RTL stylesheet only — the
>   English render is byte-identical, asserted upstream and in `tests/lp612/bidi-caps.test.js`).
> * **Per-language page caps** (`render_lp.js`): `pageCapsFor(lang)` — English **7/6** (warn 6/5);
>   Urdu **9/7** (warn 8/6) *(since 2026-09-06, bd-oak77.12 — see the v9.2 type-scale note below;
>   they were EN 6/4 · UR 7/6 for two days)*. *(Raised one sheet per language on 2026-09-04, bd-vjk68: EN teach
>   5→6, UR support 5→6, aimed at where the 9 live overflows actually were — 6 EN teach, 3 UR
>   support. Was EN 5/4 warn 4/3, UR 7/5 warn 6/4. That raise landed HERE FIRST and left the skill
>   behind for a few hours; it was **mirrored upstream on 2026-09-04 under bd-09m6a** — the four
>   constants, §8 of the brief, the regenerated flash briefs and upstream's own cap assertions —
>   so the two homes agree again and this is NOT a divergence.)* Word budgets in
>   `lint_lp.js` are deliberately untouched: identical content volume, more paper. The caps
>   hunks were applied to the vendored file BY HAND around the §3.2/3.3/3.4 divergences — never
>   blind-copied.
> * **`brief_author_v3.md`**: new §7c (writing Urdu and English on the same page) + the Urdu
>   page-cap note in §8, and the previously-pending skill→vendor delta (the `DUPLICATE_DIAGRAM`
>   section, "20 types") rides along — the two copies are byte-identical again.
>
> `lint_lp.js` and both schemas remain byte-identical to upstream.

> **Partial re-vendor 2026-09-03 (bd-x4xxm): `lib/template.js` only.** Fixed upstream first and
> copied byte-for-byte; upstream's own suites were run there (`test/packing.js` added, 13
> assertions; 7 of 8 files green, `diagram_overlap_gate` red before and after on an unrelated
> rejected-sample artefact). **No new divergence** — §3 is unchanged, and the pre-copy diff
> showed exactly the four hunks of that change and nothing else. `render_lp.js` was NOT touched,
> so its §3.2/§3.3/§3.4 divergences are intact; `lint_lp.js` remains byte-identical.
>
> What changed: three repeated structures used to be emitted as ONE indivisible atom each — the
> page-2 `homework_key` and `model_answers` card grids and the teach part's homework list — so
> the packer had nowhere legal to break inside them and pushed each whole block to a fresh page.
> They now emit one atom per grid ROW / per item, which is the cut already shipped for practice
> items and MCQs. It is visually lossless: the grid gap and the list gap the split removes are
> exactly the `sp-2`/`sp-1` atom margins that replace them, and `.blk` has no box of its own.
> Measured on the n=24 study's own documents: 27 of 46 parts within cap → 28, and the packer's
> page counts are unchanged everywhere else.

**Vendored on 2026-09-02**, from the working tree of that skill (the skill is not versioned in
this repo, so there is no upstream commit SHA to quote — the newest source mtimes at the time of
copy were `lint_lp.js`, `render_lp.js` and `lib/` from 2026-09-01/02 and
`brief_author_v3.md` from 2026-09-02). **A future re-vendor should record the SHA if the skill
has by then landed in a repository of its own.**

The prose contract for the pipeline — the twelve blocking gates, the page caps, the type floors,
the word budgets, the two schema versions and the one layout path — is the skill's
`reference/lp_v9_render_pipeline.md`. Read it before changing anything here. Its own order of
authority applies inside this directory too: **quote a number from `render_lp.js` /
`lint_lp.js` / the schema, never from a doc, including this one.**

### What was deliberately NOT vendored

| Upstream | Why not |
|---|---|
| `lp_author/author_lp.py` | Its **control flow** was ported to `bot/shared/services/lp612-author.service.js` (see §4). The Python itself has no place in a Node worker. |
| `lp_author/retrieve.py` | Same: ported to `bot/shared/services/lp612-pagetruth.service.js`. |
| `lp_author/visual_check.py` | Transliterated to `lp_html/visual_check.js` upstream and vendored from there (2026-09-04). The Python stays as the AUTHORING lane's gate; the two tables are kept identical by hand and asserted equal by a 62-document parity replay. **Change one, change both.** |
| `lp_html/phone_gate.py` | A human-review tool (rasterise → 390px phone sims → **look at them**). It belongs to the authoring workflow, not to the serving path. |
| `lp_html/test/`, `lp_author/test_lp_author.py` | Upstream's own suites. This repo tests its own services in `tests/lp612/`; running upstream's suites here would need their fixtures, their runner and a browser. **This is a real coverage gap — see §5.** |
| `lp_html/samples/`, `lp_author/samples/` | Fixtures and corpus. Large, and not needed to serve. |
| `lp_html/diagrams/figure_locator.py`, `.venv`, `out/` | Authoring-time tooling and build output. |
| `lp_author/brief_author_v{1,2}.md` | Superseded by v3. |
| `lp_html/package.json`, `package-lock.json` | The three runtime deps (`ajv`, `katex`, `openchemlib`) are declared in `bot/package.json` instead. |

---

## 2 · Runtime requirements

**npm** (declared in `bot/package.json`): `ajv`, `katex`, `openchemlib`, plus `playwright-core`
(already present) for the render pass.

**Optional, degrade gracefully — neither is installed on Railway and neither needs to be:**

* `python3` + Pillow — `lib/template.js` shells out to `lib/clean_figure.py` to tone-correct a
  faint textbook scan. On failure it warns and uses the raw crop.
* `python3` + schemdraw in `diagrams/.venv` — `diagrams/types/circuit.js` uses it for circuit
  SVGs. The `.venv` was not vendored, so this path returns `null` and the engine falls back to
  its own drawing. **Circuit diagrams will therefore look different here than in the upstream
  authoring runs.**

**Writes to disk:** `lib/template.js` caches cleaned raster figures under
`bot/vendor/lp-v9/.figcache/`. Only raster `textbook_figure` blocks reach that path; typed
`diagram` blocks are pure JS.

---

## 3 · Divergences from upstream — the complete list

Every one is marked with a `VENDOR DIVERGENCE` comment at the site.

### 3.1 `lib/fonts.js` — font resolution re-anchored

* `REPO_ROOT` was six levels up from `lib/`, i.e. the operator **workspace** root. It is now
  four levels up, i.e. **this repo's** root (`bot/vendor/lp-v9/lib` → repo root). It is only used
  to relativise report paths and to resolve a doc-relative figure `src`, so this is a
  correction of meaning, not a workaround.
* The workspace font fallbacks (`06_Logs & Misc/…/mewaka-sample-report/…`,
  `02_Main Rumi Bot/fonts/…`) are **removed**. The four faces are vendored into `./fonts` and
  that is the only candidate. `tests/lp612/vendor-integrity.test.js` asserts `fontCss().missing`
  is empty, so a dropped face fails loudly instead of rendering tofu against a system font.

### 3.2 `render_lp.js` — chromium channel (**the Linux/Railway fix**)

Upstream: `pw.chromium.launch({ channel: "chrome" })`. `channel: "chrome"` means *the Google
Chrome installed on this machine*. Railway's container has no Google Chrome — it has the
chromium that `playwright-core`'s postinstall downloads — so upstream's launch would throw there
on every render.

Now: `chromeChannel()` returns `process.env.LP612_CHROME_CHANNEL` if set (`"bundled"` maps to
*no channel*, i.e. playwright's own chromium); otherwise `"chrome"` on **darwin** (a dev laptop
has Chrome, and it is what the golden renders were eyeballed against) and **undefined
everywhere else**, which is the bundled chromium. `launch()` is called with `{}` when the channel
is undefined, never with `{channel: undefined}`.

The same reasoning applies to the no-playwright CLI fallback: the hardcoded macOS
`/Applications/Google Chrome.app/...` path became `CHROME_CLI_BIN`, overridable with
`LP612_CHROME_BIN` and defaulting to `google-chrome` off darwin.

> **NOT VERIFIED ON LINUX.** This change is reasoned from playwright's launch contract, not
> measured on a Railway container. The first real Railway render is the test.

### 3.3 `render_lp.js` — a programmatic entry point

Upstream had only a CLI `main()` that ended in `process.exit()`. A long-lived worker cannot call
that, and shelling out to `node render_lp.js` would put a subprocess and a stdout parse between
the caller and its errors.

`main()` was therefore split in two, with **no change to any render logic**:

* `renderDoc(opts)` — does the work and **returns** `{report, reportPath, problems, warnings,
  htmlPath, pdfPath, pagesByPart, probe, pdfPages}`. Schema and overlay failures, which upstream
  reported by `console.error` + `exit(1)`, now `throw` an `Error` with `.code` of
  `SCHEMA_INVALID` / `OVERLAY_INVALID` and an `.errors[]` array.
* `main()` — the thin CLI shell: parse argv, call `renderDoc`, print, choose an exit code.

`renderDoc` and `chromeChannel` are added to `module.exports`; nothing was removed from it.

### 3.4 `render_lp.js` — playwright resolution

Upstream tried a machine-local path into another repo's `node_modules` before the bare
`require("playwright-core")`. Here `playwright-core` is a real `bot/package.json` dependency, so
the bare require is the only candidate. This also makes the root Jest suite's
`moduleNameMapper` stub the seam that stops a unit test launching a browser.

### 3.5 The judge is not ported at all

Upstream `author_lp.py` calls a Haiku "rubric v3 judge" before and inside the revision ladder.
**It is out of scope for this lane and no part of it is here**: no `judge()`, no judge score in
the author service's result, no judge input to the revision prompt.

That is a *deliberate scope cut*, and it is the safe direction: upstream's own §0 rule 2 is
"THE LLM JUDGE IS ADVISORY. IT IS NEVER THE GATE OF RECORD" — it scored 100 on a plan a subject
expert tore apart. Dropping it removes an advisory signal and a per-round LLM call; it removes
no gate. The consequence to know: upstream's ladder can reject a round for a judge-score drop as
well as for a defect-count rise, and **the ported ladder can only see the defect count.**

### 3.6 The video link — MOVED to a resources line at the top of page 1 (2026-09-03)

Two edits, in order, and the second is the one that stands.

**First**, a video line was added to the coaching corner and then **removed**, because the lane
already had a video path nobody had grepped for: `lp612-author.service.js` does
`parseYt(segment.yt)` then `applyVideo(doc, video)`, which sets the development section's `video`,
and `lib/template.js` had rendered that as a labelled anchor since v8. The coaching-corner copy was
a SECOND copy of the same link on the same document, on the support page -- the page that hits the
4-page cap.

**Then**, on operator feedback (*"YT link didnt appear in my lesson? Isnt it supposed to? Somewhere
at the top perhaps? In resources?"*), the surviving link **moved** out of Development and into a
compact **resources line at the top of page 1**, directly under the outcome box:

    [tv] Video: youtu.be/<id>

Properties worth keeping if this is ever re-cut:

* **It is a MOVE, not an addition.** `resourcesLine` reads the SAME
  `sections[<development>].video`; the old `.blk vid` emission in `after()` is gone. One link, one
  place. Asserted by a test that counts the line's marker across the whole document.
* **The data still never passes through the model.** `applyVideo` writes the url onto the parsed
  document after every LLM reply, so the printed link is curated data and cannot be invented.
* **It costs no page.** Measured before and after on the gate fixture: `teach 4 / support 3`,
  0 problems, both times. Page 1 is the busiest page and the teach part is often at its cap, so
  the line is deliberately the URL ALONE -- not the title, channel, duration and "why" the old
  inline block printed.
* **CLASS NAMES ARE A MINEFIELD HERE.** It is `.vres`. `.res` is already the KaTeX result block and
  `.vid` was the old inline video block; a colliding class silently inherits someone else's box,
  which happened once already during this work.
* **Urdu:** the visible url is wrapped in U+2066 ... U+2069 INSIDE the link text, the same fix the
  coaching corner's phone number carries. The label follows the page's own pack (`L.video`).
* **Only http(s) becomes an anchor**, and no pick renders nothing at all -- no label, no dash, no
  empty box. Most of the corpus has no pick on any given night.

Verified at byte level rather than by eye: the produced file carries a `/Link` annotation with the
watch URL (`qpdf --qdf` then grep `/URI`; `check_links.sh` in the FEAT-080 `staging_render_proof/`
folder). The engine matters -- the headless browser driven through the automation library emits the
annotation, while the no-library CLI fallback produces a byte-valid file with NO annotations at all,
so a link checked on that path proves nothing about the deployed one.

`render_lp.js` carries no video plumbing: the earlier `renderDoc({ video })` option was removed with
the coaching-corner line and was not reinstated, because the document already holds the pick.

### 3.7 `render_lp.js` — container launch flags

Two flags on the browser launch that matter ONLY on a container, and only under load (`bd-v60qf`):

* `--disable-dev-shm-usage` — a container's `/dev/shm` defaults to 64MB. The browser keeps its
  shared memory there, and a 9-page A4 render with four embedded faces and SVG diagrams exhausts
  it. The tab dies mid-render, and it surfaces as "the render failed" with no readable
  out-of-memory anywhere.
* `--no-sandbox` — the sandbox needs kernel privileges the Railway container does not grant;
  without it the browser can fail to start at all.

Both are harmless on a dev box, which is exactly why nothing on a laptop would ever catch their
absence. Upstream does not carry them because upstream renders on a workstation.

Asserted at the launch boundary in `tests/lp612/render.test.js` — there is no way to observe this
from outside the process, so the launch call is the only place the requirement can be recorded.

### 3.9 `render_lp.js` + `lib/template.js` — the page packer is EXACT, not greedy (2026-09-04)

Upstream `packAtoms()` is greedy first-fit: fill until the next atom does not fit, break, then walk
backwards over `glue`. It is kept, renamed `packAtomsGreedy`, exported, and still tested — it is the
baseline every claim below is measured against, and it is what produced every lesson delivered
before this date. `packAtoms` is now an exact O(n²) dynamic program over the same atom model, the
same capacity and the same two legality rules.

**Why a search is needed at all.** Over a UNIFORM page box greedy first-fit is already optimal for
ordered items, so a cleverer search would buy nothing. The box is not uniform: a continuation page
pays the "…continued" strip, and one that opens MID-section also pays that section's repeated bar —
so the box of page k+1 depends on which atom opens it, and greedy picks that opener blindly. That is
the only place a page can be won, and the DP models it exactly by keying its state on "a page starts
at atom i" (page 1 is exactly the page starting at atom 0, so the furniture is fully determined
without carrying a page index).

Objective, lexicographic: **pages**, then **orphans** (a break right after a `glue` atom, allowed
only on a page holding that one atom — greedy's own escape hatch), then **front-loading** (the
fullest page here, which is greedy's rule).

**Measured on 62 real lesson documents** (39 delivered off staging + the 23-cell n=24 study),
re-rendered with both packers on the same machine:

```
pages          582 -> 582   (0 saved)
parts over cap   4 ->   4   (0 rescued)
documents whose pagination changed at all: 0 of 62
```

Greedy was already page-optimal on every part of every document in the corpus, and the DP proves it
rather than assuming it. **This change is therefore not a page saving** — see the packer's own
doc-comment for why the −4.6% / "5 over cap → 0" figure it was commissioned against is a continuous
lower bound (Σ ceil(content px ÷ capacity px)) that ignores atom indivisibility and per-page
furniture, and is not reachable by any packer. What it does buy:

* **optimality is now guaranteed, not incidental** — a future document where greedy leaves a page on
  the table cannot silently cost one;
* **a latent overflow defect is gone.** After its backwards walk over glue, greedy re-accumulates the
  page's atoms *without re-checking the cap*, so the page can paint past its own bottom edge. On 300
  randomised atom shapes greedy beat the DP on page count 58 times and in **all 58** it was because
  greedy had overflowed. The DP never does.

The brief also asked for an even-fill tie-break ("avoid a near-empty final page"). Two variants were
built and run over the whole corpus, and **both were rejected on the measurement**: Σ slack² levels
the document and dropped teach page 1 of `grade_11_physics` from 1064px (full) to 741px for zero
pages saved — the exact "way too much open space" defect the atom packer was built to remove; and
counting pages under 70% full re-broke 33 of 62 documents and, on `c11`, moved the stranded page out
of the end of the support part into a 314px hole in the middle. Front-loading was chosen instead
precisely because it reproduces greedy's breaks wherever greedy was optimal, so no break lands
anywhere the shipped packer would not have put one. The even-fill question is real (43 final pages in
the corpus are under half full) but it is a product decision with its own evidence.

`lib/template.js` gains four `glue` marks, for adjacencies greedy preserved only by ACCIDENT — it
breaks as late as it can, so it separated them only when the second atom genuinely did not fit,
whereas an exact packer chooses freely and would find those breaks:

* `page2` section A — the board diagram is glued to its draw-order card. They are one instruction in
  two atoms; split across a page the teacher gets a finished board on one sheet and the order to draw
  it on another.
* the teach `hero` and the `seq` strip, and the support `p2head` — a break under a masthead prints a
  sheet carrying a title and nothing else.
* `sectionAtoms` now forwards `glue` from `after(s)` exactly as it already did from `before(s)`. No
  atom from `after()` sets it today, so this changes nothing — but the asymmetry silently dropped any
  glue such an atom declared, and a dropped glue is now a split a reader sees.

Tests: `tests/lp612/page-packer.test.js` (18) — the mid-section headline case, glue chains and the
single-atom escape, per-page overhead for a mid-section vs own-bar opener, both top-margin rules, the
front-loading equivalence, and the invariants against greedy.

### 3.10 The v9.2 type scale — NOT a divergence, and applied as identical hunks (2026-09-06)

Operator, for the third time: *"could we please increase the font on the lesson plan even further
to ensure its readability? Currently, it's very small, and it's very hard to read. Please increase
the size by 1 or 2 pt, or figure out what makes it readable if one is holding a phone at an arm's
length distance."*

**Body 18px → 21px, every other size by the same factor** (`TYPE_SCALE = BODY_PX / BODY_PX_V91` in
`lib/template.js`, applied by `scaleTypeCss` to our stylesheet only). Floors derived
(`BODY_FLOOR_PX = scaledPx(18)` = 21, `CHIP_FLOOR_PX = scaledPx(14)` = 16.33). Caps EN 6/4 → **7/6**,
UR 7/6 → **9/7**, and §8 of the brief and its three flash copies carry the new budget. Gutters, the
`--sp-N` ladder and the leading are byte-identical to v9.1 — nothing was clawed back to pay for the
type.

**Why 21 and not 20.67 (a flat +2pt).** `bot/shared/templates/niete-brand.js` already declares
`TYPE_FLOOR = { body: 21, small: 16.5, label: 15.5 }` as the type floor for every teacher-facing
rendered artefact. The vendored engine does **not** `require` that module — reaching into the host
app's brand layer is a divergence upstream could never carry — so the NUMBER is shared and the CODE
is not, and `tests/lp612/type-scale.test.js` asserts the two agree so they cannot drift silently.
(That assertion SKIPS LOUDLY on a base where `niete-brand.js` does not exist, which is the case on
`main` today: the quiz lane that introduced the token has not been promoted.)

**Not a divergence.** The same hunks are in the skill copy, and `test/type_scale.js` upstream pins
the same contract plus a browser-backed pagination snapshot on three corpus documents. Applied as
**surgical hunks in both trees, never a whole-file copy**, because the two had already diverged in
both directions (§3.9's `glue` marks are ours; the caps were stale upstream) and copying either
file over the other would have silently reverted whichever was ahead.

**One thing this DID close.** Measured on 2026-09-06, this workspace's skill copy still carried
`MAX_PAGES {teach:5,support:4}` / `MAX_PAGES_UR {teach:7,support:5}` — the pre-bd-vjk68 numbers —
despite the bd-09m6a mirror note above. Both homes now read 7/6 and 9/7. If the mirror is expected
to have landed and had not, the same is worth re-checking for the rest of that change.

**The measurement, and the honest limit.** An A4 page fit to a 390-px phone is scaled by 0.4912
before anyone reads it, so the v9.1 body arrived at an x-height of 0.80 mm = 6.85 arcmin at 40 cm,
against a ~12-arcmin critical print size for fluent reading — 57%. v9.2 reaches 67%. **No step of
one or two points closes that gap; the ratio needed is ×1.75 and a ×1.75 type costs 2,261 pages
over the 62-document corpus against today's 579.** The route that does reach it is a phone-first
page size, which changes print behaviour and is priced, not shipped, in
`prod_golive_2026-09-06/07_font/OPTIONS.md` §4. The Urdu-specific ×1.15 (`RTL_TYPE_SCALE` in the
brand token) is priced in §5 and also not shipped.

Corpus cost of what DID ship: 579 → 775 pages (+33.8%), median lesson 9 → 12 pages, documents over
cap 1/62 → 3/62 at the new caps.

**Still the smallest type on the page:** the diagram engine's 13.5px label floor
(`diagrams/lib/svg.js`, `requiredBox()`) did NOT move — it sizes labels against the figure's own
column, not the page's body scale, and raising it re-lays every diagram in the corpus behind the
overlap sweep. It is now 43% of the readability floor against the body's 67%. Bead filed.

### 3.11 `lint_lp.js` — render-laws 22-24: WARMTOPIC, REDUNDANT, LABELACT (2026-09-11)

Three new lint checks (`bd-i2udq`): a warm-up item must be about today's lesson, not a
content-free icebreaker (render-law 22); a figure's legend must add content beyond its caption, not
restate it (render-law 23); a board `draw_order` line must open with an imperative, not merely name
what's already there (render-law 24, English + Urdu).

**WARMTOPIC and LABELACT's English half — NOT a divergence, applied as identical hunks in both
trees.** `WARMUP_ICEBREAKERS` (the 8-pattern icebreaker list) and `LABELACT_EN` (the ~39-verb
anchored regex) are byte-identical between this copy and upstream's
`.claude/skills/curriculum-baked-lesson-plans/scripts/lp_html/lint_lp.js` — confirmed by direct
diff, 2026-09-11. Both lists were adopted from upstream wholesale rather than maintaining a
narrower vendored list in parallel (upstream's icebreaker list is a superset of this copy's prior
3 patterns; its verb list drops this copy's prior "arrow"/"connect"/"plot" but adds ~20 verbs, e.g.
"solve").

**Post-adoption fix, same day: "rule" added to `LABELACT_EN`, applied identically in both trees.**
False-positive validation against a real corpus (`PK_G10_PHYS_CH14_REFLECTION.agastya.lp.json`,
schema-3.0) found a genuine board-work imperative — "Rule the mirror line and hatch behind it."
("rule" = draw a straight line with a ruler) — that neither this copy's prior list nor upstream's
adopted list recognised. Added `|rule` to both trees' `LABELACT_EN` alternation (still byte-identical
between them) with red-first TDD: `tests/lp612/labelact.test.js` now carries 10 cases, the 10th
encoding this exact false positive.

**LABELACT's Urdu half — a genuine, permanent divergence, kept deliberately.** Upstream's Urdu
check is a single regex of exact conjugated forms (`لکھیے`/`لکھیں`/… — 13 forms, no fallback). This
copy merges that exact-form list with its own prior loose-stem match —
`LABELACT_UR = { test: (s) => LABELACT_UR_EXACT.test(s) || LABELACT_UR_STEMS.test(s) }` — so an
informal or otherwise-inflected imperative upstream's exact list doesn't spell out (e.g. "لکھو")
still passes here but would false-positive upstream. This is real coverage this deployment's Urdu
teacher traffic needs; upstream does not carry it and is not expected to.

**REDUNDANT — same check logic, independently-worded message; a cosmetic divergence.** The
comparison itself (`norm()` collapsing punctuation/case/whitespace, then
`nc === nl || nc.includes(nl) || nl.includes(nc)`) is functionally identical in both trees. Only the
`fail()` message string and the surrounding comment differ in wording — each tree's copy was
authored independently rather than as one hunk applied twice. Not worth reconciling byte-for-byte;
the check's behaviour is the same either way.

Tests: `tests/lp612/warmtopic.test.js` (8), `tests/lp612/labelact.test.js` (10),
`tests/lp612/redundant.test.js` (7) — all red-first against this branch's unmodified `lint_lp.js`.

### 3.12 `diagrams/index.js` + `diagrams/lib/tex.js` — TeX is converted at the spec boundary (2026-09-14)

`renderDiagram(spec)` now runs a deep, non-mutating TeX → Unicode pass over every string in the
spec before handing it to the type module (`bd-3emr5`). `diagrams/lib/tex.js` is new here: a
verbatim copy of `bot/shared/utils/tex-to-unicode.js` with a header block on top.

**Why it is a copy and not a require.** Nothing under `bot/vendor/lp-v9/` reaches into
`bot/shared/` — the tree is hermetic, which is what lets it be re-vendored, or pushed back up to
`lp_html/diagrams/`, as one unit. A cross-boundary `require` would make `diagrams/` unusable
outside this repo. `tests/lp612/bd-3emr5-diagram-latex.test.js` asserts the vendored file is the
shared file byte-for-byte below its header, so the copy cannot quietly rot.
**Edit the shared file, then re-copy; never edit the vendored one.**

**Why the conversion sits at the spec and not at the egress.** `Svg.prototype.text()` is the single
place every drawn string passes through, but `esc()` there escapes only `& < > " '`, and — more to
the point — `wrap()`/`measure()` run *before* it. A `$…$` span can already be split across two
wrapped lines by the time `text()` sees it, which is exactly how the bug was reported: literal
LaTeX broken over two lines in the Grade 10 determinant lesson's WRONG/CORRECT panel. The spec is
the last point at which a span is still whole. Converting there also covers all 17 types and the
`title`/`caption`/`source`/`note` strips in `svg.js` at once, and Unicode is shorter than its TeX,
so the pre-computed widths over-reserve — the safe direction (`panels.js`: "Under-estimating is the
expensive direction").

**Not a KaTeX port.** The bead was filed against a `_mathText()`/`mathBoxH()`/KaTeX path said to
have been added upstream for `bd-y86qu`. **That code does not exist in this tree** — `grep` for
`hasMath|mathLines|_mathText|mathBoxH` under `bot/vendor/lp-v9/` finds nothing, and `bd-y86qu`
records that its fix was made directly in a shared checkout rather than a worktree. So the leak
here is wider than the bead describes (the strips leak too, not only panel bodies) and the fix
stands on its own. KaTeX would not help regardless: it emits HTML + CSS, and this is SVG.

**Shared-file change that rides along.** `tex-to-unicode.js` gains `\begin{…}`/`\end{…}`
(`bmatrix` → `[ ]`, `pmatrix` → `( )`, …), `\\` → `; ` and a bare `&` → `, ` inside a maths span,
so `adj = $\begin{bmatrix}5 & -4\\ -2 & 6\end{bmatrix}$` reads as `adj = [5, -4; -2, 6]`. Matrices
are the commonest maths in the Grade 10 lessons, and `\\` was the one command whose old fallback
emitted a backslash, against the module's own stated rule. This changes the WhatsApp body path
(`bd-lafr9`) the same way, for the better.

Upstream carries none of this yet. Push `diagrams/index.js` + `diagrams/lib/tex.js` up at the next
re-sync.

**Second shared-file change (2026-09-23): a mixed number.** `convertMath` wrote `$2\frac{1}{3}$` as
`21/3` — the whole part ran into the numerator, and a teacher read twenty-one thirds. The frac branch
now joins a whole number written straight before a fraction with a NO-BREAK SPACE (`2 1/3`), chosen
because U+00A0 is a bidi common separator and keeps the mixed number one run inside an Urdu line.
Made in the shared file and re-copied here under the header, as the rule above says; the class quiz's
own local pre-pass for the same case (`quiz-math.js`) was removed in the same change, so there is one
rule. Covered by `tests/lp612/tex-mixed-number.test.js`. Push it up with the rest of §3.12.

**Third shared-file change (2026-11-26): a bare caret exponent.** Authors also write exponents with no
delimiters — `x^2`, `3^40`, `10^-5` — and `texToUnicode` left them as source because it only converted
inside `$…$`. Outside a span, a caret attached to a letter, digit or closing bracket now becomes a
superscript when every exponent character has one (`2x²`, `3⁴⁰`, `10⁻⁵`); otherwise the caret stays
(`y^(1/3)`). Re-copied here under the header. Covered by `tests/lp612/caret-exponent-body.test.js`
(bd-zrdvmi.74.1).

### 3.13 `lint_lp.js` — `overlayTargets()`: the lesson's title, and figure labels (2026-09-14)

Two decisions inside `overlayTargets()` left English on an otherwise Urdu page, on the first Urdu
lessons this lane delivered (d04/d05/d06, 2026-09-05). Both are fixed here (`bd-x3dn6`, `bd-8g1u7`),
and both are changes to **which pointers the overlay is allowed to carry** — nothing else moves. The
overlay-writing pass in `lp612-author.service.js` sees only the pointer→English map, so widening the
target set is the whole lever; no prompt, no schema and no renderer change goes with it.

**`bd-x3dn6` — `/provenance` was skipped whole.** `OVERLAY_SKIP_ROOTS` dropped the entire block.
That is right for what most of it holds — publisher, curriculum, edition, the operator's
`source_quality_flags` about the scan — because a translated citation no longer matches the book on
the teacher's desk. It is wrong for `topic`, which is not citation at all: it is the lesson's TITLE,
drawn at four sites in `lib/template.js` from one pointer (the document `<title>` :2474, the hero
:1589, the page-2 head :2184, the running header of every continued page :1512). «Rational and
Irrational Numbers» headed a page that was otherwise 74% Urdu. `chapter` and `chapter_title` join it
for the same reason. The root is now narrowed to `["/video", "/revisions", "/ur_overlay"]` and
`/provenance` is gated per field by `OVERLAY_PROVENANCE_KEYS = {topic, chapter, chapter_title}`.

`subject` is deliberately excluded. `SUBJECT_NAMES_UR` / `subjectNameFor()` in
`bot/shared/config/lp612-subject-order.js` already produce the Urdu subject name the WhatsApp
caption prints (`bd-63dea`); a model translating it a second time is how the caption and the PDF
header end up disagreeing about what the subject is called.

`lib/overlay.js` needed no change — `applyOverlay` never froze `/provenance/topic`, so the linter's
target list was the only thing standing between the pointer and the render.

**`bd-8g1u7` — figure labels were never targets.** Not because a rule excluded them, but because
`isInstructionProse` wants ≥ 8 characters AND two runs of two-or-more Latin letters, and a label is
a short single word by nature: `Nucleus` fails on length, `p_photon` fails on word count, `p_e-`
fails on both. So an Urdu physics lesson kept every English label in its figures — arguable for a
symbol, not for a bio schematic or a flow chart. `walk()` now carries two facts down the tree:
whether it is inside a diagram `spec`, and which display key the current string hangs off
(`DIAGRAM_DISPLAY_KEYS` = label, labels, text, title, caption, note, alt, name). Inside a spec, and
only there, a display string may be a single word.

`isDiagramLabel` is what keeps notation out: a string carrying `_` or `^` is a symbol, and one with
no run of three Latin letters is not a word. The fields a renderer PARSES rather than prints — tex,
smiles, equation, formula — are not display keys at all and stay frozen through `MACHINE_KEYS` and
`frozenReason`. The display-key check also has to bypass the `OVERLAY_SKIP_KEYS` shortcut in the
object walk, because `name` is on that list for a brand and a font and is also what several diagram
types call their label.

Covered by `tests/lp612/overlay-urdu-chrome.test.js` (8 tests), including the negatives: citation
metadata, `subject`, a physics symbol, the machine fields, and a short label outside a spec.

Upstream carries neither fix. Push both hunks up at the next re-sync.

**`bd-yhd16` — `overlayChromeGaps()`, a third divergence, added 2026-09-17.** Widening the target
set fixed everything authored AFTER it. It did nothing for what was already stored, because
`ur_overlay` is frozen into the document at authoring time and is never recomputed at render time.
Measured against production on 2026-09-17: of 389 ready Urdu renders, **82 still serve an English
title**, each missing exactly the provenance pointers this section added.

The lane that carries them forward is `reuseFromPreviousVersion` in
`bot/workers/lp612-author.worker.js` — a template bump is a re-render, not a re-authoring
(`bd-oak77.12`), and the overlay pass is explicitly skipped on a reuse, so a pre-`bd-x3dn6`
document is re-rendered with its English chrome into a NEW row at the new template version, where
it is a permanent cache hit. `overlayDefects` cannot see it: coverage is a fraction over the whole
document and the chrome is three pointers out of ~92, so a fully-translated body with an English
title scores ~0.97 and passes.

`overlayChromeGaps(doc)` names the offered `/provenance` pointers a document has no non-blank Urdu
string for. It is **derived from `overlayTargets`**, so adding a fourth key to
`OVERLAY_PROVENANCE_KEYS` extends it with no second edit; an Urdu-medium book returns `[]` for the
same reason `overlayDefects` does. Exported as `overlayDefects.chromeGaps` beside `.targets`, and
as a named export for the worker. It is a READER — no existing call path changes behaviour.

Covered by `tests/lp612/overlay-chrome-reuse-gate.test.js` (9 tests) and
`tests/lp612/overlay-chrome-reuse.e2e.test.js` (4 tests, the whole tap-to-upload chain).

Upstream carries none of the three fixes, and has no reuse lane for this one to belong to. Push
the first two hunks up at the next re-sync; `overlayChromeGaps` stays ours.

### 3.14 `lint_lp.js` + `g5c_cleared_names.json` — the G5c native-speaker review, carried as data (2026-09-17)

`bd-zipoe`. Rule 1 (RELIGIOUS_MARKS) demanded ﷺ after every whole-word `محمد`. `محمد` is also one
of the commonest given names in Pakistan, so a **delivered** Grade 10 Urdu lesson
(`grade_10_urdu.p2c05.p135-135.tafheem`, v9.6) carried five fails on `سیّد ولی محمد` — the poet
Nazeer Akbarabadi's real name — four of them on teacher-facing paths, and the auto-repair round
answered by attaching the Prophet's salutation to a non-Prophet name. §3.11's `isCompoundGivenName`
(`bd-gyrg8`) cannot reach this shape: it reads the word AFTER `محمد`, and here `محمد` is the LAST
word of the name, so the next word is the ordinary `اور`.

**The fix is a list, not a rule, and that is the whole point.** Brief §4c / gate G5c: *"Automated
checks do NOT clear religious content: the native-speaker review remains a hard hold before any
teacher delivery."* A heuristic deciding which `محمد` is not the Prophet is exactly the automated
clearance that forbids. So nothing in this hunk decides anything. The new
`bot/vendor/lp-v9/g5c_cleared_names.json` **is** the review: every whole-word `محمد` in the Grades
6-12 page-truth corpus, gathered into 298 distinct phrases and marked one by one by Amena Ahmed,
the named reviewer of record, on 2026-09-17 — 254 `person`, 44 `prophet`, none undecided. The
polarity of the marks was confirmed by her directly, after the review document's own printed legend
was found to be inverted; the file records that, the source path and the source's sha256 in its own
header.

The source lives in the workspace repo (`08_Grades 6-12 LP Build/_g5c_native_speaker_review_2026-09-17/Q2-decisions.json`)
and is gitignored there, so it cannot be read from disk at runtime. It is carried here deliberately,
as committed data. All 298 decisions are kept; only the review's descriptive columns
(`occurrences`, `books`, `example`, `reading_aid_group`) are dropped, since none of them is consulted
at match time.

`person` CLEARS. `prophet` never clears and never blocks on its own — it exists only to arbitrate
where two decided phrases cover the same word (`حضرت محمد` is prophet; `حضرت محمد باقر رحمہ اللہ`
is person). Longest decided phrase present wins, and on equal length the blocking mark wins. Letting
`prophet` block directly would be wrong in a way worth recording: the review contains a bare
single-word `محمد` row, so a blocking list would re-break every `bd-gyrg8` case. **A `محمد` that
matches nothing is not cleared — the gate fails, unchanged. Fail-closed, always.**

Matching is on the normalised WORD SEQUENCE, not the bytes: the books print `سیّد` with a shadda
where the review recorded `سید`, and `اقبال` appears with and without ؒ. Each word is compared with
its combining marks (U+0610–U+061A, U+064B–U+065F, U+0670, U+06D6–U+06ED) removed and its edge
punctuation trimmed — the same "read through aeraab" the surrounding rules already do.

The §3.11-era comment at `COMPANION_SALUT_LATIN_RE` says rule 3 "deliberately refuses to keep a
corpus of companion names". That position is unchanged and the comment now says so explicitly: rule 1
carries a corpus because a dated, named human review of those exact phrases exists; rule 3 carries
none because no such review exists for companion names. When one does, rule 3 may carry it the same
way.

Covered by `tests/lp612/religious-marks-cleared-names.test.js` (15 tests — the four production
strings, aeraab, punctuation, plus the regression half: bare `محمد`, `حضرت محمد`, `محمد بن عبداللہ`,
`محمد مصطفیٰ`, an unreviewed name of the same shape, a cleared and an uncleared `محمد` in one
sentence, longest-match arbitration) and `tests/lp612/religious-marks-cleared-names.e2e.test.js`
(4 tests through `authorLessonPlan`, both directions: delivered, and refused).

Upstream has neither the check nor the data file, and should not be sent the data file — it is this
deployment's human review, not a general rule. Push nothing of §3.14 up at the next re-sync.

### 3.15 `lint_lp.js` + `g5c_cleared_names_en.json` — the same G5c review, for the LATIN lane (2026-09-17)

`bd-5t71f` (P0). §3.14 gave the Urdu lane a list. The Q2 ruling it executed — *"since we will have
lots of Muhammads not the prophet but regular ppl, get a list approved from the page truths so we
know which names can come up and dont need the salutation"* — was never executed for the other
script. `g5c_cleared_names.json` is keyed on the **Urdu word sequence**, and exactly one of its 298
decided phrases contains any Latin at all. Rule 1's ENGLISH branch (`TRANSLIT_PROPHET_RE`, medium
`en`) has neither §3.11's `isCompoundGivenName` nor §3.14's `clearedByReview`, so it matches
`Mohammad`, finds no honorific in the remainder `" Ali Jinnah"`, and refuses. The Urdu lane clears
`محمد علی جناح`; the English lane refuses `Mohammad Ali Jinnah`, and an English-medium Pakistan
Studies lesson naming the Quaid is refused outright — the teacher gets nothing. Measured against the
live corpus: **436 unhonorified Latin occurrences on 192 pages across 33 books**, the largest being
`grade_7_history` (93, every one of them bare), `grade_8_history` (48/48), `grade_6_english` (44/49)
and `grade_12_pak_studies_english` (41/50).

**The fix may not be a grammar rule.** Porting `isCompoundGivenName` into the Latin lane would be
the automated clearance brief §4c forbids, wearing a Latin hat. So this lane is driven exactly as
§3.14 drives the Urdu one — off the reviewer's approved list, and off nothing else.
`clearedByReviewEn()` is §3.14's `clearedByReview()` with a Latin word key: `person` CLEARS,
`prophet` never clears and only ARBITRATES overlapping phrases, longest decided phrase wins, and on
equal length the blocking mark wins. **A name that matches nothing is not cleared — the gate fails,
unchanged. Fail-closed, always.**

The word key folds case and trims edge punctuation, and also trims a trailing English possessive
(`Jinnah's` is the same NAME as `Jinnah`), because the books set the same name as prose, as a
heading, and inside parentheses. That is orthography, not judgement — a word still has to equal a
word the reviewer decided on. The slot test (which word of a decided phrase the rule can be standing
on) is built from `TRANSLIT_PROPHET_RE.source` itself, so adding a token to that rule cannot silently
make it unclearable; it is a separate `RegExp` object so it cannot disturb the global rule's
`lastIndex` inside the `exec` loop.

**`g5c_cleared_names_en.json` SHIPS EMPTY AND CLEARS NOTHING.** It is the socket, not the clearance.
The candidate list is derived from the page truths by
`08_Grades 6-12 LP Build/_g5c_english_name_lane_2026-09-17/probes/extract-english-names.js` — a
read-only sweep that lifts `TRANSLIT_PROPHET_RE` and `TRANSLIT_HONORIFIC_RE` out of this file's own
source text so it cannot drift from the rule it feeds — and is with Amena Ahmed for the G5c sign-off
as `English-name-list-for-approval.md` (134 phrases, 467 occurrences, 198 pages, 0 unreadable).
Until her marks come back, every Latin match is refused exactly as it is today and production
behaviour is unchanged. Dropping her decided file into this path is the only remaining step.

Covered by `tests/lp612/religious-marks-cleared-names-en.test.js` (11 tests against a FIXTURE
clearance, since the real list is empty: cleared name, caps, possessive, parentheses, plus the
regression half — bare `Mohammad`, an unreviewed name of the same shape, a `prophet`-marked phrase,
equal-length arbitration, a cleared and an uncleared `Mohammad` in one sentence, the honorified
form, and the Urdu lane proven untouched) and
`tests/lp612/religious-marks-cleared-names-en.e2e.test.js` (5 tests through `authorLessonPlan`, both
directions: delivered, and refused). The two `it.skip`/`test.skip` placeholders filed as bd-5t71f in
`religious-marks-false-positives.test.js` and `religious-marks-delivery.e2e.test.js` are un-skipped
by the same commit, as their notes asked.

Upstream has neither the check nor the data file, and should not be sent the data file — it is this
deployment's human review, not a general rule. Push nothing of §3.15 up at the next re-sync.

### 3.16 `diagrams/lib/tokens.js` — the Urdu font stack names the family NIETE pages embed (2026-09-23)

A figure's Urdu text is HTML inside a `foreignObject`, styled with `FONT.urdu`. Upstream's stack is
`'Noto Nastaliq Urdu', 'Gulzar', 'Noto Naskh Arabic', serif` — right for the LP renderer, which
embeds Nastaliq under that name. The NIETE page templates (the teacher's quiz PDF among them) embed
the same font under the brand family `'NastaliqUrdu'`, so when a figure sat on such a page none of
the four names resolved. A Mac has Noto Nastaliq Urdu installed system-wide and drew the letters;
the Railway worker has no system Urdu font and drew **nothing**. Seen on sandbox: a `word_blank`
question on سلام reached the child as س ل ☐ م and the teacher's PDF as four empty tiles.

The fix adds `'NastaliqUrdu'` as the SECOND name in the stack. Where `'Noto Nastaliq Urdu'` exists
(the LP renderer, the child's figure PNG, a Mac) nothing changes; on a NIETE page it resolves to the
embedded face. Covered by `tests/quiz/transcript-quiz-teacher-figure-fonts.test.js`, which renders
the real figure through the real teacher template and requires every Urdu stack in the figure to
name a family that page embeds, ahead of any non-Nastaliq fallback. Upstream does not need it and
should not be sent it: it is this deployment's family name. Keep it at the next re-sync.

### 3.17 `diagrams/lib/pictogram.js` — the school bag is drawn here, not taken from OpenMoji (2026-09-23)

OpenMoji 15's black-variant backpack (`bag`, `bag_school`, hexcode 1F392) is an arch with a bar across
it and a small loop on top — no straps, no pocket. At a child's phone size, three of them in a counting
question ("تصویر میں کتنے بستے ہیں؟", a grade-3 Urdu quiz on sandbox) read as lanterns or birdcages.
`inner()` now returns this deployment's own backpack for those two names (`OWN_GLYPHS`, marked
`VENDOR DIVERGENCE` at the site): a rounded body, two shoulder straps bowing out at its sides, a carry
handle, and a front pocket with its flap and tab — drawn to the same glyph contract the build script
enforces (72-unit grid, `currentColor` ink, stroke 2, round caps, `data-ov="skip"` on every element),
so every type that draws a pictogram is unaffected otherwise. The OpenMoji SVG files and `index.json`
are untouched: the names stay in the roster and the licence record, only the drawing is replaced.
Covered by `tests/quiz/pictogram-school-bag.test.js`. Worth offering upstream (lp_html's early-years
roster has the same glyph); keep it at the next re-sync unless upstream has taken it.

### 3.18 The grade 1-5 maths manipulatives — `lib/pictogram.js`, `types/base_ten.js`, `types/count_objects.js`, `types_manifest.json`, `visual_check.js` (2026-09-24)

A grade 1-5 maths quiz could not draw the objects its lesson counted with. Measured across the 421
ICT grade 1-5 maths slide scripts, the diagram tokens are dominated by manipulatives — `counter`
2,317, `dot` 604, `bundle` 547, `stick` 289, `sq`/`tile`/`square` 347, `bigbundle` 58, `flat` 43 —
and the pictogram set had none of them (its `stick` is OpenMoji's *wood*, a log). Four edits:

* **`lib/pictogram.js`** — beside §3.17's backpack (`OWN_GLYPHS`, untouched), two geometric glyphs, `counter` (an accent disc with an ink rim, painted
  like `count_frame`'s own counters) and `tile` (a square in the cool token), held in a
  `LOCAL_GLYPHS` table beside the OpenMoji index rather than in it, so `build_pictograms.js` (which
  rewrites `index.json`) can never drop them. Plus `ALIASES` — `dot`/`bead`/`marble`/`circle` →
  `counter`, `sq`/`square` → `tile` — resolved inside `key()` so every type that draws a pictogram
  accepts the lesson's own word. `names()` lists the new glyphs and never the aliases. A third local
  glyph, `stick` (a thin counting stick in the clay token, the stick `base_ten` bundles), REPLACES
  the OpenMoji glyph filed under that name, which is its *wood* — a log. None of the three is
  licensed from anyone; the OpenMoji attribution is unchanged.
* **`types/base_ten.js`** (new) — a place-value mat: hundreds, tens and ones as loose sticks,
  bundles of ten and big bundles of a hundred (`model: "bundles"`, default) or as cubes, rods and
  flats (`model: "blocks"`). One headed column per place, hundreds → tens → ones left to right in
  both languages; a zero is an empty column; no digit or count is ever drawn. `count_objects`
  could not stand in: a place-value picture carries a 1 and a 0, and that type refuses both.
* **`types/count_objects.js`** — rows being COMPARED (more than one row) stay on one line each, up to
  ten: the default `perRow` was `min(5, count)` for every shape, so a compare row of six wrapped its
  sixth thing onto an unlabelled line and "which row has more?" was drawn as three rows. A single
  row still wraps at five, and an explicit `perRow` still wins.
* **`types_manifest.json`** — the `base_ten` entry (count 28 → 29). Its limits avoid the word
  "column" on purpose: the quiz lane filters manifest limits that match its LP-page pattern, and
  those two lines are what tells a quiz author that a zero is drawn empty.
* **`visual_check.js`** — `base_ten` and its aliases added to V5's legal set and to `CANON`, the
  same way the early-years eight were: V5 accepts a figure the engine draws. No 6-12 brief offers
  it (`tests/lp612/brief-field-coverage.test.js` lists it with the early-years types).

Covered by `tests/quiz/transcript-quiz-figure-manipulatives.test.js` (through the quiz lane's own
`renderFigureSvg` / `validate` / `buildAuthorPrompt`). Upstream does not have any of this; if the
skill adopts the type, take its copy and drop this entry. Keep all four at the next re-sync.

### 3.19 The v6 two-page layout — `lib/template.js`, `render_lp.js`, `lib/continuous.js` (2026-09-24, bd-f01ob)

Operator-approved v6: page 1 teaches, page 2 supports. In the template, the board plan leaves the
Introduction and becomes support section A, and the sequence strip loses its `Next:` leg. In the
renderer, after pass 1 has packed and probed the phone pages (still the length gate — PAGE COUNT,
PAGE TARGET, `pagesByPart`), each part is rebuilt with no breaks and printed on a named `@page` sized
to its measured height (`lib/continuous.js`, new file), so the PDF is exactly 2 pages. If a part
cannot be measured, the phone pages are restored and printed as before. The PDF cross-check compares
against the printed page count. The Chrome-CLI fallback still prints phone pages. **Re-vendoring
over this reverts the layout to phone pages** — carry it forward or port it upstream.

### 3.20 A thousands place for `base_ten`, and six more pictograms — `types/base_ten.js`, `types_manifest.json`, `lib/pictogram.js`, `assets/pictograms/` (2026-09-24)

Two additions to §3.18's manipulatives, both measured against the 421 ICT grade 1-5 maths slide scripts.

* **`types/base_ten.js` — a `thousands` place (0-9).** Grade 3's place-value lessons are four-digit
  ("Count up to 9999" draws 1986 as `[cube] / [flat]×9 / [rod]×8 / [dot]×6`; "Compare numbers" writes
  "5 thousands, 2 hundreds, 6 tens, 3 ones"), and the mat stopped at hundreds. A thousand is drawn out
  of ten hundreds in each model: `blocks` — a CUBE, a flat's 10x10 face with its top and side receding
  (oblique, depth 40) and each receding face cut into ten layers; `bundles` — ten big bundles tied into
  one block, a big bundle's face with the same receding top and side (depth 24). The thousands column
  sits left of the hundreds in both languages; the hundreds column is drawn EMPTY under a number that
  has thousands and no hundreds (2014); `places: 4` asks for an empty thousands column. Default heads
  "Thousands" / "ہزار"; the quiz lane passes its own from the catalog (`tqPlaceThousands`). Thousands
  are capped at 9 (`MAX_BY_PLACE`) — more is a five-digit number, which no grade 1-5 lesson builds from
  blocks — while the other places keep 0-20. Two new examples (1986 blocks, 2014 bundles in Urdu).
* **`types_manifest.json`** — the `base_ten` entry names `thousands` in `optional`, `for` and three of
  its four limits (still without the word "column", per §3.18).
* **`assets/pictograms/` — three OpenMoji glyphs**, added the normal way: `sources.json` gains
  `sweet` ← "candy", `cookie` ← "cookie" and `lily` ← "lotus" (a water lily — Unicode has no lily), and
  `build_pictograms.js` rebuilt the set. The rebuild reproduced the existing 255 glyphs byte-for-byte
  (checked by a full-directory diff in a scratch copy) and added `svg/{sweet,cookie,lily}.svg`,
  their `index.json` rows and one new author in `ATTRIBUTION.md` (now 258 glyphs).
* **`lib/pictogram.js` — three local line-art glyphs and five aliases.** OpenMoji has no date, samosa
  or bangle, so `LOCAL_GLYPHS` draws them in OpenMoji's own manner (outline, `currentColor`, stroke 2,
  round caps, `data-ov="skip"`, a `data-part` on every stroke): a DATE (plump oval, cap and stem, three
  wrinkles across it), a SAMOSA (a triangle with bulging sides and rounded corners, the folded seam and
  its pinch marks, fried blisters) and a BANGLE (a thin tilted band: rim, hole, depth, three beads). Each
  was rendered at phone size on a question card and redrawn until it read as the thing (a straight-sided
  samosa read as a tent; a date with one long crease read as a seed). `ALIASES` adds the lessons'
  other words: `biscuit` → cookie; `candy`, `toffee`, `laddu` → sweet; `pebble` → stone.

Coverage after the change, measured by running the lesson-plan parser over the same 421 scripts: 712
of the 747 object rows now resolve to a pictogram (was 652); the 60 rows that moved are sweet 12, date 8,
cookie 7, lily 7, bangle 6, samosa 5, pebble 5, biscuit 4, candy 2, toffee 2 and laddu 2. The 35 still
falling back to a counter are finger, sticker, glass, roti and one-offs. The three lessons that build a
thousands place now quote their worked example whole instead of being told to keep to three places. Covered by `tests/quiz/base-ten-thousands.test.js` and `tests/quiz/pictograms-lesson-objects.test.js`.
Upstream has none of this; keep all of it at the next re-sync, and offer the thousands place and the
three local glyphs upstream with §3.18.

### 3.21 `match` takes its handle letters from the spec — `types/match.js`, `types_manifest.json` (2026-09-24)

The `match` type drew `A`/`B`/`C`/`D` down its lettered column unconditionally. That suits a lesson-plan
page, which has no lettered options of its own. On a quiz card it collided with the card's own option
letters: the options are pairings of the handles ("A-2", "B-1"), so a card read "A: A-2", the button
letter beside the handle letter.

* **`types/match.js`** — a new optional `handleLetters` (an array, at least as long as the column). The
  lettered column draws those strings; without it the type draws `A`/`B`/`C`/`D` exactly as before, so a
  lesson-plan page renders byte-for-byte as it did. The header comment names the key.
* **`types_manifest.json`** — `handleLetters` added to `match`'s `optional`. The `for` line and the
  options limit no longer name the letters ("lettered down one side and numbered 1/2/3 down the other";
  the candidate pairs are "a handle letter and a number"), because on a quiz card they are not A/B/C.

The quiz lane (`transcript-quiz-figure.js` `relabelLetterParts`) sets `handleLetters` to `P`/`Q`/`R`/`S`
on every match figure and renames the A-D it finds in the question's stem, options and feedback, the
scheme it already uses for every other lettered part. Covered by
`tests/quiz/transcript-quiz-figure-match-and-names.test.js`, including the default-letters case. Upstream
has no `handleLetters`; keep it at the next re-sync (it changes nothing for a spec that omits it) and
offer it upstream.

### 3.22 A `count_objects` row may carry its own colour — `types/count_objects.js`, `types_manifest.json` (2026-09-24)

`count_objects` drew every thing in ink, so a picture could not show a PART of a set. On staging a quiz
asked for "the set of coloured pencils" over five identical outline pencils (two in the top row, three
below), keyed 2/5, and nothing in the picture was coloured.

* **`types/count_objects.js`** — a row may carry `color`, one of the palette tokens the other types
  already use (`ink`, `accent`, `leaf`, `cool`, `warn`, `plum`, `clay`, the same map as
  `compare_size.js`). Its things are drawn in that colour. A row without it, or with an unknown word, is
  drawn in ink exactly as before, so every existing spec renders byte-for-byte.
* **`types_manifest.json`** — the `rows` limit names `color` among a row's fields.

The quiz lane (`transcript-quiz-figure.js` `figureMismatch`) now counts a row's share of the set, or a
row's count under a question that names a colour or a shading, as an answer the picture can produce only
when that row looks different from the others (its own picture, colour or name). Covered by
`tests/quiz/transcript-quiz-figure-visible-subset.test.js`. Upstream has no row colour; keep it at the
next re-sync and offer it upstream.

### 3.23 `count_objects` draws 1, and 0 as an empty tray; an empty ten-frame — `types/count_objects.js`, `types/count_frame.js`, `types_manifest.json` (2026-09-24)

`count_objects` refused any count under 2 ("one of something is not something to count"). That floor stood
for one real misuse — a round-6 session drew ONE goat and asked which word the picture matched — but it also
refused the grade 1 lesson on the numbers 0 to 4, whose own examples are one car and an empty circle: a
sandbox quiz on that lesson failed FIGURE_RENDER on three attempts running and the teacher got nothing.
Subitising 1 and zero-as-the-empty-set are that lesson's content.

* **`types/count_objects.js`** — a row's `count` may be 1 (one thing is drawn) or 0: an empty row is one
  line holding a dashed, unfilled rounded tray (`stroke-dasharray`), three cells wide or as wide as the row
  it is compared with, with its `label` in the gutter as usual. Dashed and unfilled so it reads as a place
  for things, never as a thing to count. A `count` that is missing or not a number now throws ("needs a
  `count`") instead of being read as 0; a negative count throws; `group` is ignored on an empty row. Three
  examples added (`count_objects_one_en`, `count_objects_zero_ur`, `count_objects_compare_zero_ur`). Every
  spec with counts of 2 or more renders byte-for-byte as before.
* **`types/count_frame.js`** — a `ten_frame` of `count` 0 is an empty frame (ten empty boxes); a `tally`
  of 0 draws nothing and still throws, pointing at the empty ten-frame. Example `count_frame_ten_0_en`.
* **`types_manifest.json`** — the `count_objects` and `count_frame` limits say so.

Whether one thing is a COUNT depends on the question, which the engine never sees. The quiz lane checks it
where the question is known: `transcript-quiz-figure.js` `singleThingNotACount` (FIGURE_NOT_A_COUNT — a row
of 0 or 1 needs a numeric key or a stem that asks how many / which has more / which has none),
`figureMismatch` (an empty tray produces 0 and nothing else), and `drawsEmptySet` (the validator's
FIGURE_BLANK ink floor is 1 for a lone empty tray). Covered by
`tests/quiz/transcript-quiz-figure-counts-zero-one.test.js`. No 6-12 brief offers either type, so a
lesson-plan page is unaffected. Upstream still has the floor of 2; keep this at the next re-sync and offer
it upstream with the lane's question check as the reason the engine can drop the floor.

### 3.24 UNWORDED_Q catches bare headings and stops failing common verbs — `lint_lp.js` (2026-09-25)

`unworded()` had no test in this repo. The first catch-rate suite
(`tests/lp612/unworded-q-catch-rate.test.js`, bd-oak77.34) failed 16 of 49 hand-written cases. The
fixes are all in the frame test, each marked `VENDOR DIVERGENCE (bd-oak77.34)`:

* **`COMMANDS_UR` matches whole words only.** It used to match inside other words, so `کس` matched in
  کسر and عکس, `کب` in مرکب, and `دیں` in بنیادیں, and bare Urdu headings passed as framed. The
  alternation is now wrapped in `(?<![\p{L}\p{M}])…(?![\p{L}\p{M}])` with the `u` flag. `شمار` is
  removed: on its own it is a noun (اعداد و شمار), and its imperative, شمار کریں, is framed by کریں.
* **`HEADING_OF`.** A leading `<word> of` is removed before `COMMANDS` is tested, so "Order of a
  matrix", "Use of articles" and "Balance of forces" are treated as headings. A real verb later in the
  string still frames the question.
* **`COMMANDS` gains 20 verbs** (make, copy, rewrite, translate, classify, construct, mark, tell,
  interpret, analyse/analyze, summarise/summarize, outline, suggest, record, count, observe, sort,
  discuss). Without them, questions like "Classify these animals…" and "Translate the sentence…" were
  rejected as unworded, and each rejection cost a revision round.

Upstream (`.claude/skills/curriculum-baked-lesson-plans/scripts/lp_html/lint_lp.js`) has none of this.
Offer the same patch upstream, and keep it at the next re-sync.

### 3.25 `lint_lp.js` — objectives are gated by name, and a short prose line is prose (2026-09-25, bd-oak77.40)

An Urdu plan of an English-medium book could still print English in three places. Two of the fixes are
here in the vendor tree:

* **`overlayObjectiveGaps(doc)`** (new; also `overlayDefects.objectiveGaps`) — the `/objectives/*`
  pointers `overlayTargets()` offers that have no non-blank Urdu string. It is built like
  `overlayChromeGaps()` (§3.13) and for the same reason: objectives are a handful of pointers out of
  ~90, so an overlay with every objective in English still cleared the 50% coverage floor.
  `overlayDefects()` now adds **OVERLAY_OBJECTIVES_MISSING** whenever it is non-empty, whatever the
  coverage. So the overlay pass throws OVERLAY_TOO_THIN (the English PDF is still delivered), and
  `lint()` fails it at `overlayExpected`. The worker's reuse lane refuses a stored document on the same
  function (reason `overlay_objectives_untranslated`). OVERLAY_MISSING and its coverage rule are
  unchanged. Urdu-medium books return `[]`.
* **`isInstructionProse()`** — a string of 8 or more characters that contains a space and one word of
  4 or more letters is now prose, as well as any string with two or more words. Under the old rule a
  materials line such as "textbook p.91-93" was never offered for translation. SLO codes and board
  text, the exam bank, `/video` and the skip keys are still excluded, because they are excluded by
  pointer and key, not by this test. This rule adds more targets, so the 50% floor is measured over a
  slightly larger set.

The third fix is bot-side and not a vendor divergence. `lp612-render.service.js` writes the doc to disk
with `provenance.subject` set to the Urdu subject name when `lang` is `ur`. That covers the five sites
where the template prints the subject; the stored lpDoc keeps its English name. Keep all of this at the
next re-sync.

### 3.26 The diagram label floor, prose in a molecule formula, and a long warm-up label — `diagrams/lib/svg.js`, `diagrams/types/{bio_schematic,flow,labelled_figure,ray_diagram,timeline,base_ten,count_frame,punnett,chem_equation,molecule}.js`, `lint_lp.js`, `lib/template.js` (2026-09-25)

* **The diagram label floor is one constant, 14 at the A4 measure (bd-oak77.15, option C).**
  * `diagrams/lib/svg.js` exports `MIN_LABEL_PX = 14`, and `requiredBox()` defaults to it.
  * `lib/template.js` takes `DIAGRAM_MIN_PX_A4` from it (was 13.5). `DIAGRAM_MIN_PX` is still that
    value scaled by the figure column, so it is now 14 × 455/729 = **8.74px** on the phone page
    (was 8.43).
  * Lint 10d and `figureSlot()` already read `DIAGRAM_MIN_PX`, so they follow.

  Page geometry and the body/chip floors are unchanged. Raising the floor to the 16.33px chip size
  would be a redesign and is out of scope.

  Two sets of changes bring every engine example up to 8.74px at FULL_COL with 0 overlaps. Test:
  `tests/lp612/diagram-label-floor.test.js`.
  * **Ported from upstream (f439c00):**
    * bio_schematic's heart-loop label, the flow tag, the ray-diagram axis handle and the
      timeline detail/era labels go from `SIZE.tiny` to `SIZE.small`.
  * **Vendor-only, kept divergences.** Upstream measures at the A4 column, where these already pass:
    * `labelled_figure` `MAXW` is 676. Upstream uses 696, which is its A4 figure; at the 455px
      phone column the limit is 676.
    * `base_ten` heads are `SIZE.label * 1.75` (was 1.4). The heads are the mat's only text, and a
      four-place blocks mat (1310 wide) had put them at 7.05px; they are now 8.82px.
    * `count_frame`: two ten-frames use a 61-unit cell (was 66), so the figure is 668 wide
      (was 718). A frame with no text is judged at the `SIZE.small` fallback; it is now 8.85px
      (was 8.24). A single frame keeps 66.
    * `punnett`'s phenotype legend is `SIZE.caption` (was `SIZE.small`). The dihybrid square is now
      8.9px (was 8.57).

* **Prose in a `molecule` formula slot (bd-oak77.24).** The formula typesetter drops every space,
  so `formula: "phospholipid (bacterial membrane component)"` printed as one run-together word.
  There are three changes:
  * `chem_equation.js` gains `isFormula()` (exported): a string with two lower-case letters in a
    row, outside a state symbol, is a word and not a formula.
  * `molecule.js` stops typesetting such a string and appends it to the name line instead.
  * `lint_lp.js` adds `moleculeFormulaDefects()` (exported), which reports a blocking `FIGURE`
    defect for the `molecule`/`smiles`/`structure` types.

  **Upstream already has the first two changes.** The code is the same as upstream's, and only the
  comment in `molecule.js` is worded differently. Its lint check
  (10f) has the same message, but it sits inside the `full`-gated diagram-render loop and covers
  section diagrams only. Here it runs in the `gSpecs` loop (not gated on `full`, and it also covers
  `page2.board_final.diagram`), next to `atomDefects()`. Test:
  `tests/lp612/molecule-formula-prose.test.js`.
* **A long SPACED REVIEW label no longer squeezes the warm-up question (bd-oak77.31).**
  * `.wu .kind` gains `max-width:50%`.
  * A label longer than `WU_OWN_LINE_CHARS` (32 visible characters) gets the class `kind own`.
    `.wu .kind.own` is `float:none; display:block`, so the label sits on its own line under the
    question.
  * Short labels keep the float, and their markup is byte-identical.

  **This is a kept divergence.** Upstream's fix is a flex rule (`flex`/`min-width` on
  `.kind`/`.q`), but this tree's warm-up row is a float layout (bd-a8veu.5), so that rule does not
  apply here. Test: `tests/lp612/warmup-provenance-layout.test.js`.
### 3.27 An Urdu line under each English board block — `lib/overlay.js`, `lib/template.js`, `lint_lp.js` (2026-09-25, bd-oak77.42)

On an Urdu render of an English-medium book a `board` block's `text` stays English: it follows the
exam's language and `frozenReason()` still refuses it. What changes is that the Urdu page now prints
ONE Urdu line directly under it that explains the board to the teacher. The line comes from the
overlay pass, as a new **derived** overlay target:

* **`lib/overlay.js`** — new `GLOSS_KEY` and `glossSource(doc, ptr)`. The pointer `<board block>/gloss`
  does not exist in the stored document; `glossSource` returns the board's English text for it (and
  `undefined` for anything else). `pointerSet` lets `applyOverlay` create `gloss` on the render clone
  in exactly that case. `frozenReason` is unchanged, and the stored document is never rewritten, so
  the board schema (`additionalProperties:false`, `{type,id,text}`) still validates — `renderDoc`
  validates the raw document before `applyOverlay`.
* **`lint_lp.js`** — `overlayTargets()` offers `<board ptr>/gloss` for every board block whose text is
  prose (`isInstructionProse`), except in an Urdu-medium book or under a skip root/frozen pointer.
  New `overlayBoardGlossGaps(doc)` (also `overlayDefects.boardGlossGaps`), built like
  `overlayObjectiveGaps()` (§3.25); `overlayDefects()` adds **OVERLAY_BOARD_GLOSS_MISSING** naming the
  pointers whenever it is non-empty, whatever the coverage. Each gloss is also one more coverage
  target, so a document with N board blocks has N more targets than before.
* **`lib/template.js`** — `R.board` appends `<div class="gloss" dir="rtl" lang="ur">&#x200F;…</div>`
  inside the board atom, only when `ctx.rtl` and the gloss is non-blank. The `.gloss` rule (Nastaliq
  stack, unitless line-height 2.05) sits in the RTL-only block, so the English stylesheet and English
  renders stay byte-identical. No `·` is emitted.

Bot side (not a vendor divergence): `lp612-author.service.js` sends the board text as the source for a
gloss key (`buildOverlayPrompt`), keeps gloss keys through `sanitizeOverlay`, and adds brief rule 9
("a key ending in /gloss is not a translation"). **The worker's reuse gate
(`lp612-author.worker.js`, `chromeGaps`) deliberately does NOT refuse on gloss gaps** (operator
decision, 2026-09-25): a stored Urdu document without glosses still re-renders, with no gloss line,
and the top-up lane — which derives its delta from `overlayTargets()` — backfills the glosses.
`/fbise_slos` and `page2.board_final` are out of scope. Keep all of this at the next re-sync.

### 3.28 `brief_author_v3.md` + all three flash briefs — the unnamed-character pronoun rule (2026-09-25)

*(Numbered 3.28, not the next free slot after 3.24 — §3.26 and §3.27 are claimed by other branches
working this file concurrently, and a SYNC.md conflict there is expected.)*

L6 "Gender-neutral register" covered addressing the teacher neutrally, Urdu verb-stem neutrality
for the teacher/pupil "you", and naming both girls and boys in worked examples — but said nothing
about an UNNAMED incidental character in a worked scenario ("the lab assistant", "the shopkeeper",
"the driver"), who was left to whatever pronoun the model happened to pick (bd-oak77.32, Defect A:
an unnamed character in a worked scenario drew a gendered pronoun).

L6 now closes that gap: an unnamed incidental character never gets a guessed gender — name them, or
use they/them for every reference. `tests/lp612/author-brief-gender-neutral.test.js` drives the real
`authorLessonPlan()` and asserts the instruction reaches the system prompt for the standard brief and
each of the three flash siblings.

**This is a LOCAL-ONLY divergence, not a straight re-vendor** — it was written directly into this
vendored copy rather than fixed upstream first (upstream sits in the operator's own workspace skill,
outside this repo and outside this worker's reach), so §1's "no upstream commit SHA" caveat applies
here too until it is folded back. `VENDOR DIVERGENCE` comments mark all four sites. Offer the same
sentence upstream at the next re-sync, and regenerate the flash briefs there with
`build_flash_brief.py` rather than hand-copying this local edit over a future regeneration.

### 3.29 `lib/overlay.js` — the mistakes-box label is "What pupils say or write" (2026-10-05, bd-k3ry8) — NOT a divergence, identical hunk

Amena, on GK G1 day 1 (an oral lesson): "no writing in this lesson, its the first, and remember this
is grade 1!" `LABELS.en.pupilSays` printed "What pupils write" on every plan. It is now "What pupils
say or write", UR "طلبہ کیا کہتے یا لکھتے ہیں". The same two lines changed upstream in the same pass,
so a re-vendor keeps them. Test: `tests/lp-v8/bd-k3ry8-pupil-says-label.test.js`.

### 3.8 Nothing else

Both schemas and every other file in `lib/` are **byte-identical to upstream**, with the single
exception of the four `glue` marks in `lib/template.js` recorded in §3.9, the warm-up label rule and the engine-owned `DIAGRAM_MIN_PX_A4` in `lib/template.js` recorded in §3.26, and the board-gloss changes to `lib/overlay.js` and `lib/template.js` recorded in §3.27. The `diagrams/` tree is
byte-identical apart from §3.12 (`index.js`, plus the new `lib/tex.js`), §3.16 (`lib/tokens.js`, the Urdu font stack), §3.17 (`lib/pictogram.js`, the school-bag glyph), §3.18 (`lib/pictogram.js` again, the new `types/base_ten.js`, `types/count_objects.js`, `types_manifest.json`; `visual_check.js` also carries §3.18) §3.20 (`types/base_ten.js`'s thousands place, `types_manifest.json`, `lib/pictogram.js`'s date/samosa/bangle and aliases, and three OpenMoji glyphs added to `assets/pictograms/`), §3.21 (`types/match.js`'s `handleLetters`, `types_manifest.json`), §3.22 (`types/count_objects.js`'s row `color`, `types_manifest.json`) and §3.23 (`types/count_objects.js`'s counts of 1 and 0, `types/count_frame.js`'s empty ten-frame, `types_manifest.json`) and §3.26 (`types/chem_equation.js`'s `isFormula()` and `types/molecule.js`'s prose degrade, which differ only until the next re-sync because both are already upstream; `lib/svg.js`'s `MIN_LABEL_PX` and the `SIZE.tiny`→`SIZE.small` changes in `types/bio_schematic.js`, `types/flow.js`, `types/ray_diagram.js` and `types/timeline.js`, which are also upstream; and the kept phone-column divergences in `types/labelled_figure.js`, `types/base_ten.js`, `types/count_frame.js` and `types/punnett.js`). `lint_lp.js` is no longer wholesale byte-identical — see §3.13 for the two `overlayTargets()` fixes and `overlayChromeGaps()`, §3.25 for `overlayObjectiveGaps()` and the short-prose rule, §3.27 for the derived board-gloss target and `overlayBoardGlossGaps()`, §3.14 for the G5c cleared-name list (which also adds `g5c_cleared_names.json`, a file upstream does not have), §3.15 for its Latin-lane twin (which adds `g5c_cleared_names_en.json`, likewise), §3.26 for `moleculeFormulaDefects()`, and §3.11 for its three new checks
(render-laws 22-24): two of the three (WARMTOPIC, LABELACT's English half) landed as identical
hunks in both trees, one (LABELACT's Urdu half) is a genuine kept divergence, and one (REDUNDANT's
message text) is a cosmetic one. The renderer's `MAX_PAGES` / `WARN_PAGES` / `BODY_FLOOR_PX` /
`CHIP_FLOOR_PX` moved on 2026-09-06 (§3.10) — **in both homes, to the same values**, so they are
still not a divergence. `brief_author_v3.md` and its three flash siblings
(`brief_author_v3_flash_{maths,sci,prose}.md`) are likewise no longer byte-identical to upstream —
see §3.28 for the local-only L6 pronoun-rule edit. Verify with §6's diff command.

---

### 3.30 Urdu section and support-page badges — `lib/overlay.js`, `lib/template.js` (2026-10-05, bd-psa3u)

Amena (5 Oct): "Urdu should have everything in Urdu", then "change the badges too". Urdu LPs printed
Latin I/D/A/C/H on the section bands, A/B/C on the support-page bands, and "1." in the board-order list.

* **`lib/overlay.js`** — `LABELS.ur` gains `badge` (introduction ۱ … homework ۵: the section's place in
  Urdu digits, because Urdu initials collide, تعارف / تدریس) and `p2Badge` (الف، ب، ج، د، ہ، و، ز، ح).
* **`lib/template.js`** — new `secBadge(id, L)` / `p2Badge(letter, L)` fall back to the Latin letter when
  the label set has no badge, so English is byte-identical. `bar`, `p2bar` (now takes `L`) and the
  continued-bar rebuild print through them; the `data-sec="p2-A"` key stays Latin. In rtl the
  board-order `<ol class="ord">` gets `style="list-style-type:persian"` (the vendor has no
  `olListStyle`, so the value is literal), and `.p2bar .badge` is `width:auto; min-width:21px;
  padding:0 5px`, because الف clips a fixed 21px square.

Test: `tests/lp-v8/bd-psa3u-urdu-badges.test.js` on fixture `tests/fixtures/lp-v9/GK_g1_seg2.ur.lp.json`.
The workbench renderer carries the same change (`lib/badge_ur.test.js`). Keep it at the next re-sync.

### 3.31 A scoped painter for pictograms — `lib/pictogram.js` (2026-10-05)

The web child quiz draws the engine's nouns in colour; the WhatsApp PNG and the LP renderer keep the
OpenMoji line art. `withPainter(painter, fn)` sets a painter for ONE synchronous render and restores
the previous one in `finally`. While it is set, `drawPictogram` asks `painter(key)` for the noun's
inner markup (72-unit grid) and draws that instead, except for (a) the locally drawn manipulatives
(`LOCAL_GLYPHS`: counter, tile, stick, date, samosa, bangle) and (b) a call that passes a colour
other than the plain ink (a compare row coloured on purpose keeps its colour, because the difference
is the question). A painter that returns null for a noun leaves the line art. With no painter set
the output is byte-identical. The painter is supplied by `bot/shared/services/quiz/pictures/`
(Microsoft Fluent Emoji Flat, MIT). Test: `bot/tests/quiz/web-quiz/web-quiz-pictures.test.js`.
Upstream has no web page, so this stays local; keep it at the next re-sync.

### 3.32 A narrow base-ten mat — `types/base_ten.js` `stack` (2026-10-06)

`stack: true` puts each hundred and thousand on its own line in its column, so the mat is
narrow and tall instead of wide. The web quiz page asks for it (web-quiz-figure `forPage`):
three flats side by side made an 849-unit mat whose tens rods drew 6.5 px wide in a 344 px
phone box; stacked they draw ~9 px (the mat is then bound by the page's 46% height). A
stacked column's minimum width is one piece, not two. Absent (the lesson-plan lane, the
WhatsApp PNG) the output is byte-identical.

### 3.33 A Quranic-marks fallback behind Nastaliq — `lib/fonts.js`, `lib/template.js`, `diagrams/lib/tokens.js`, `fonts/ScheherazadeNew-*` (2026-10-06)

NotoNastaliqUrdu.ttf has no glyph for the Quranic annotation marks U+06D6-06DC, 06DF, 06E2-06E8
and 06EA-06ED (pause marks, small high/low letters, small waw/yeh). An ayah quoted in mushaf
orthography printed a box. The clearest case was the U+06E4 small high madda in «يٰۤ», on a G11
Islamiat plan. Railway's Chromium has no system fonts to fall back to. Urdu pages now also embed
Scheherazade New (SIL, OFL, `fonts/ScheherazadeNew-OFL.txt`), named directly BEHIND Nastaliq in
every stack: the RTL body, the LTR `urduScript` tail and the diagram `urdu` token. Chrome falls
back per grapheme cluster, so only a cluster Nastaliq cannot draw moves to Naskh, and ordinary
Urdu stays Nastaliq. The text itself is never altered: stripping or normalising the marks would be
editing an ayah. Cost: about 0.4 MB more base64 on a page that carries Urdu, and nothing on one that does not. The face is opt-in (`fontCss({urdu, quranic:true})`, passed only by `template.js`), so the quiz card and quiz figure, which also call `fontCss({urdu:true})`, stay byte-identical.
Test: `tests/lp612/quranic-annotation-marks.test.js` (cmap coverage plus a real-Chromium
`getPlatformFontsForNode` check). Upstream embeds Nastaliq alone, so keep this at the next re-sync.

### 3.34 Surah names, Makki/Madani examples, inheritance — `lib/religious_facts.js`, `lint_lp.js` `religiousMarks` check 0, briefs §4c.11 (2026-10-07)

Amena ruled three errors on the G11 Islamiat ch2 pp10-12 plan (bd-nnd27p): «سورۃ طٰسٓمٓ» used as
a surah name, Al-Ma'idah credited with the inheritance rulings, and سورۃ الانعام given as a Madani
example in the H4 answer key. The third is printed by the textbook itself (G11 Islamiat p.11 lists
الانعام and الاعراف as Madani), so the model was copying the book faithfully. `lib/religious_facts.js`
(new, pure) checks all three, and `religiousMarks` fails each under `RELIGIOUS_MARKS`, so it is in
`NEVER_DELIVER_CODES` with no change to the author service: the ladder re-authors and never ships it.
Check 0 runs BEFORE the detection gate, because a plan that cites a surah is religious content even
without a ﷺ or a قرآن. It stays silent when unsure. A disputed surah (13, 22, 55, 64, 76, 83, 98, 99,
112-114) is never judged. Neither is a clause that names both kinds, negates or makes an exception
(«…کے علاوہ»), nor a surah with no مکی/مدنی label next to سورت/سورۃ/آیات in its clause, block or the
question an answer key answers. A sweep of all 954 Islamiat page truths (215 surah citations) flags
only the two p.11 book errors. The briefs' §4c gains rule 11, so round one does not copy the book.
Test: `tests/lp612/religious-facts.test.js`. Upstream has none of this, so keep it at the next re-sync.

### 3.35 Solids, bar graphs, thermometers — `types/{solid,bar_graph,thermometer}.js`, `types_manifest.json`, `visual_check.js` (2026-10-09, bd-yggj4o.2) — partial re-vendor

The grade 1-5 ch11-18 build (bd-yggj4o.1) added three diagram families to the engine on 8 Oct:
`solid` (cube, cuboid, cylinder, cone, sphere and pyramid, plus prisms and pyramids on a 3-8 sided
base, with names that can be hidden), `bar_graph` and `thermometer`. Until this entry, a spec that
used them threw "unknown diagram type" here. This was a PARTIAL re-vendor, taken from the review
copy of the engine
(`ICT NIETE/workbench/scratchpad_2026-09-28/lp-v9-review/diagrams/`), not from the §1 skill path:

* **Copied byte-for-byte:** `types/bar_graph.js` and `types/thermometer.js`. `types/solid.js` was
  copied too, with the one change below.
* **`types_manifest.json`:** the upstream entries for the three, with aliases `solid_shape`,
  `cube_sphere`, `3d_shape`, `bar_chart`, `column_graph` and `thermometers`, merged in sorted
  order. The count goes from 29 to 32.
* **`visual_check.js` (VENDOR DIVERGENCE):** the three and their aliases join `DIAGRAM_TYPES`,
  with matching `CANON` rows, the same way as the early-years eight and `base_ten`. Upstream
  `visual_check` does not carry them yet.
* **`types/solid.js` (VENDOR DIVERGENCE, examples only):** upstream's single example
  `solid_g3_prisms_pyramids` drew six shapes, and its smallest label came out at 7.51 px in the
  phone column, below §3.26's 8.74 px floor. It is split into `solid_g3_prisms` and
  `solid_g3_pyramids`, three shapes each, which draw at 15.5 px and 14.0 px. The render code is
  untouched. Upstream should take the same split.
* **Not a 6-12 author type.** `tests/lp612/brief-field-coverage.test.js` lists the three with the
  early-years types. They are also NOT yet in the quiz lane's `ALLOWED_TYPES`
  (`bot/shared/services/quiz/transcript-quiz-figure.js`). Widening that is a separate change.
* **Deliberately NOT synced:** every other diff in the review copy (`lib/svg.js`, `lib/tex.js`,
  `lib/tokens.js`, `types/base_ten.js`, the pictograms and the rest). They are out of scope here
  and would undo the divergences above.

Test: `tests/lp612/diagram-solid-bar-thermo.test.js`, which runs through `renderDiagram`. When the
skill path in §1 carries these types, take its copy and keep only the `visual_check` rows and the
example split, unless upstream has adopted them.

### 3.36 An "-ud-din" `محمد` is not religious content — `lint_lp.js` `religiousMarks` detection (2026-11-11, bd-9mc3nz)

Production, 2026-11-11, render `0c9fe2dd`, `grade_7_history.c05.p081-082` (The Mughal Empire): the
Urdu overlay set "Zahiruddin Muhammad Babur" as `ظہیر الدین محمد بابر`, and the merged page failed
check 6 alone ("carries religious content but does not set needs_human_review"), so a teacher who
asked for Urdu got English. The stored English lesson has no religious content; Babur's name is its
only `PROPHET_RE` hit. Detection (`isReligious`) ran the raw `PROPHET_RE`, unlike check 1.

Detection now skips a bare `محمد` (no honorific after it) in exactly two cases: the reviewer's own
list (`clearedByReview`, §3.14), and a `محمد` directly after a word ending in `الدین` — the
Arabic-style laqab (ظہیر الدین، جلال الدین، شہاب الدین محمد …) the Prophet is never named by. The laqab clearance is refused when the word is `یوم` (یوم الدین, the Day of Judgement), or when `محمد` is followed by the ؐ mark, `(ص)`/`(صلعم)`, or one of the Prophet's own epithets (`PROPHET_CONTINUATIONS`) — the acceptance-evaluator's three probes, each pinned as a guard.
check 1's `isCompoundGivenName` is **deliberately not reused**: it reads `حضرت محمد مکہ میں…` as a
compound name, and detection is the only thing that holds that sentence. Pinned, with guards for
every real mention, in `tests/lp612/religious-detection-compound-names.test.js`.

### 3.37 Over the TEACH cap, mistakes + differentiation go back to Reference — `lib/template.js` `flowHosts`/`buildHtml`, `render_lp.js` `renderDoc` (2026-11-11, bd-9mc3nz.2)

`flowHosts` itself is a NIETE-only change (bd-a8veu.10: the two page2 groups print in the
teaching flow, not in Reference); upstream has no such function. This entry adds an off switch.

- `buildHtml(doc, { noFlowHosts: true })` makes `flowHosts` answer "no host" for both groups, so
  both print in Reference. `buildHtml` also returns `flowHosted` (does either group print in the
  flow in this build?).
- `renderDoc` paints once as before. If TEACH is over its cap and `flowHosted` is true, it paints
  once more with `noFlowHosts`, and keeps that layout only if it is over the caps by fewer pages in
  total; otherwise it paints the first layout again so the files on disk match the report. The
  report carries `flow_groups_moved` (and the return value `flowGroupsMoved`).
- Why: 132 G6-12 lessons in 7 days were delivered over the cap, all in TEACH; with the two groups
  back in Reference 72 of the 109 over-by-one lessons fit both caps (queue #57, fault 1).
- Test: `tests/lp612/over-cap-flow-groups.test.js`.

### 3.38 `brief_author_v3.md` + all three flash briefs — rule 12: a poem lesson teaches a paraphrase (2026-11-16, bd-zrdvmi.6)

ICT feedback sheet, Lesson Plan row 728: the G9 English plan for the poem "Travel" had no paraphrase
("No paraphrasing there"). The SLO map names the skill ("use paraphrasing skills to paraphrase a
poem", 9_english / 12_english) and §3's teacher quote already says a poem lesson should be built
around exam skills, but no brief told the author to paraphrase the poem. Rule 12 under "what teachers
rejected" now does: stanza by stanza (or two lines at a time), the poet's words then plain words, and
pupils paraphrase one stanza themselves, in class. `tests/lp612/author-brief-poem-paraphrase.test.js`
drives the real `authorLessonPlan()` and asserts the rule reaches the system prompt for the standard
brief and each flash sibling (red 4/4 before, green after).

**LOCAL-ONLY divergence**, as §3.28: written into this vendored copy, not upstream first. `VENDOR
DIVERGENCE` comments mark all four sites. Offer the same rule upstream at the next re-sync and
regenerate the flash briefs there with `build_flash_brief.py`.

### 3.39 Still over the TEACH cap after §3.37: homework prints only in Reference — `lib/template.js`, `lib/overlay.js`, `lib/questions.js`, `render_lp.js` `renderDoc` (2026-11-17, bd-xkkw9.2)

Builds on §3.37 (NIETE-only). Every lesson already prints its homework questions in full, with the
answers, in Reference "Homework, in full" (from `page2.homework_key`), so the teach-flow copy is a
duplicate.

- `buildHtml(doc, { hwRefOnly: true })` leaves the homework section out of the teach flow whole
  (bar, notes, items) and prints one pointer line where it was (`L.hwPointer`, en + ur, naming the
  `L.p2Hw` heading; reuses `.cite`, so no CSS changes). The section's own notes print at the top of
  Reference "Homework, in full", and each card there also carries the item's book source, which
  used to print only in the flow (`questions.js` now passes `source` on homework entries). It only
  takes effect when `homeworkMovable(doc)`: every homework item's ref (authored or derived, via
  `allQuestions`) has an answered `homework_key` entry. `buildHtml` returns `homeworkMovable` and
  `homeworkMoved`. (A first cut swapped only the ITEMS for the pointer and kept the bar and notes;
  on real Chrome it brought 2 of 40 over-cap stored lessons within the caps, so the whole section
  moves.)
- `renderDoc`: after §3.37, if TEACH is still over and `homeworkMovable`, ONE more paint with BOTH
  moves (the §3.37 groups in Reference when the lesson had them in the flow, plus `hwRefOnly`),
  whether or not §3.37's own paint was kept: the box move alone frees under a page and is often
  refused, while the two together fit. Kept only if over the caps by fewer pages in total, else the
  previous layout is painted again. Report `homework_moved` (and `flow_groups_moved` when the groups
  went with it), return `homeworkMoved`.
- A lesson that fits never takes this paint, so its files are byte-identical to before.
- Why: queue #112 (bd-xkkw9.1): ~3 in 10 lessons still over after §3.37. Measured on this change,
  real Chrome, the 183 stored English lessons of 11-17 Nov: 143 fitting lessons byte-identical;
  of the 40 over a cap, 29 now fit both caps and none pushes Reference past 3 pages.
- Test: `tests/lp612/over-cap-homework-reference.test.js`.

**LOCAL-ONLY divergence**: `VENDOR DIVERGENCE` comments mark the template (flow loop) and renderer sites.

### 3.40 Still over after §3.39: a tie goes to the shorter TEACH part — `render_lp.js` `renderDoc` (2026-11-18, bd-xkkw9.4)

Builds on §3.37 and §3.39 (NIETE-only). Both move paints were kept only when over the caps by
FEWER pages in total. A new `better(alt, cur)` keeps a move layout also when it is over by the
SAME number of pages with fewer TEACH pages: TEACH sheds a page, Reference gains one (and may go
one page over its own cap). Nothing is dropped; the teacher's teaching part is shorter.

- Only ever asked about a lesson already over TEACH, so a lesson that fits never takes it.
- Why: queue #147. After §3.39, 11 of the 183 stored English lessons (11-17 Nov) were still over
  the TEACH cap; the moves were used up, but 5 fitted TEACH if Reference grew. Measured on this
  change, real Chrome, all 183: 132 fitting lessons byte-identical; of the 51 over a cap, 7
  change: 5 reach TEACH 4 (Reference 4; one PDF 7 -> 8 pages, the other four same length), 2 go
  TEACH 6 -> 5 (same length). TEACH over its cap: 11 -> 6.
- Tests: `tests/lp612/over-cap-homework-reference.test.js`, `tests/lp612/over-cap-flow-groups.test.js`.

**LOCAL-ONLY divergence**: a `VENDOR DIVERGENCE` comment marks `better` in `renderDoc`.

### 3.41 `brief_author_v3.md` + all three flash briefs — rule 13: a reading lesson times the reading before the questions (2026-11-19, bd-zrdvmi.17)

ICT feedback sheet, Lesson Plan row 528: the G6 Urdu plan for chapter 10's reading lesson (pp.51-54)
said "we will read the text" and went straight to the comprehension questions, with no time or steps
for the reading ("اس میں ریڈنگ کا وقت شامل نہیں ہے"). No brief told the author to give the reading a
step of its own. Rule 13 under "what teachers rejected" now does: a timed reading step before the
questions, saying who reads, which pages, and what pupils look for. `tests/lp612/author-brief-reading-step.test.js`
drives the real `authorLessonPlan()` and asserts the rule reaches the system prompt for the standard
brief and each flash sibling (red 4/4 before, green after).

**LOCAL-ONLY divergence**, as §3.28 and §3.38. Cached renders keep the old plan until re-authored.

### 3.42 `brief_author_v3.md` + all three flash briefs — rule 14: a Science lesson carries a short hands-on activity, safe classroom materials only (2026-11-21, bd-ipoxhx.6)

ICT feedback sheet, Lesson Plans (6 - 12) row 8: the G7 General Science plan for chapter 3, Immunity
(pp.35-36), had no practical activity, and the reviewer asked for short hands-on activities in topics
like it. No 6-12 Science plan checked carried one; materials were the board and the textbook. Amena
ruled 21 Nov 2026 (queue #177): *"Yes, safe classroom materials only"*. Rule 14 under "what teachers
rejected" now says: every General Science, Biology, Chemistry or Physics lesson carries one 5-8 minute
hands-on activity inside the Activity step's existing minutes, rooted in the book's own activity or
figure, with no-cost classroom materials listed in `materials`, and never a flame, heat, chemicals,
blades/glass, blood or body fluids, mains electricity, tasting or lab kit. (The reviewer's own example,
a blood-stained cloth under a microscope, is exactly what the rule rules out.)
`tests/lp612/author-brief-science-hands-on.test.js` drives the real `authorLessonPlan()` and asserts the
rule reaches the system prompt for the standard brief and each flash sibling (red 4/4 before, green after).

**LOCAL-ONLY divergence**, as §3.38 and §3.41. Cached renders keep the old plan until re-authored.

### 3.43 A `cycle` diagram type — `diagrams/types/cycle.js` (new), `types_manifest.json`, `visual_check.js`, `lib/template.js`, all four briefs (2026-11-22, bd-zrdvmi.51)

ICT feedback sheet, Lesson Plans (6 - 12) row 7: the G9 Biology Krebs-cycle lesson drew its cycle on the
end-of-lesson board as a mind map and lines, never as a cycle. It was fixed by hand for that one lesson
(queue #177, a ring image placed as a `labelled_figure`); the cause was in the engine. The brief has long
shown the model `{"type": "cycle"}` as its copy-this shape (`dg-water-cycle`, "EXACT BLOCK SHAPES") and the
flash science brief lists `cycle` among the spec types, but no module drew it: `renderDiagram` threw
"unknown diagram type", so a Krebs / water / carbon / cell cycle was either a placeholder or a straight
`flow` that never closes.

- `cycle.js`: stages on one ring, stage 1 at 12 o'clock, clockwise (`lang:"ur"` anticlockwise), curved
  arrows box-edge to box-edge, the last back to the first; optional `centre` title and `arrowLabels[i]`
  (stage i → i+1) pushed outward until they clear every box. Arcs are emitted as short `L` runs, not an
  SVG `A`, because `measure.js` `flattenPath` reads only M/L/H/V/C/Q/Z. Aliases `ring`, `cyclic_process`,
  `life_cycle`. Stage items take `label` (or flow's `title`) and up to two `lines`.
- Manifest entry (count 32 → 33); V5 legality and `CANON` rows; `cycle` joins `flow`/`mindmap` in the
  Biology and General Science process group (V6); badge labels "Cycle"/چکر, "Life cycle"/دورِ حیات.
- Briefs: §4b.5 regenerated with `build_field_appendix.py` from the manifest MINUS the twelve grade 1-5
  types (the vendored briefs' scoping; the hand-annotated `ray_diagram.f` cell kept); a copyable `cycle`
  shape in §4b.4; the Biology and General Science rows name `cycle`; "one of the 20" → 21.

`tests/lp612/diagram-cycle.test.js`: 14 red on origin/sandbox 2dd1190587, 14 green after. Roster suites
(`diagram-roster`, `brief-field-coverage`, `visual-contract`, `vendor-integrity`) green.

**LOCAL-ONLY divergence** until upstream (`lp_html/diagrams/`, `lp_author/visual_check.py`) carries the type;
push the module up on the next re-sync. Cached renders keep their old boards until re-authored.

### 3.44 Light print — `lib/template.js` `css()` (2026-11-23, bd-ain69z)

ICT feedback sheet, Lesson Plan row 960, and Amena's 22 Nov break sweep: plans printed almost black on a
school printer (title, section bars, "open with this question", check, coach and board-label boxes were solid
navy / band fills, ~20% of every page near-black). Decision (queue #203): lighter, ICT and GB, English + Urdu.

- One block at the end of the sheet (after every base rule, before the RTL-only block): those boxes and
  `.s-o`/`.s-h` end `background:#fff` with dark ink; the colour survives as an INSET box-shadow edge (8px on
  the reading-start side of a section bar). Never a border: a section bar one pixel taller can push a plan
  onto another page (the §3 note on `.s-*` bands). Bar badges become a white chip with an ink ring.
- Check (fixture `GK_g1_seg2.ur`, phone format): pages 2/2 EN and UR before and after, `pdftotext` length
  identical, near-black share 19.5-22.7% → 2.7-3.5% per page. Script and pictures:
  `06_Logs & Misc/Investigations/workspace/pk-ict/general/ict-feedback-sheet-sweep/runs/q203-light-print/`.
- `tests/lp-v8/bd-ain69z-light-print.test.js`: 4 red before, green after.

**LOCAL-ONLY divergence** until upstream `lp_html/lib/template.js` carries the block (the grades 1-5 v9
PDFs are rendered there). Stored PDFs keep the dark look until re-rendered.

### 3.45 The quiz picture-maker draws what its spec says — `diagrams/types/{geometry,money,base_ten}.js` (2026-11-25, bd-cu8noh.2.6)

Four live grades 1-5 maths quiz questions were held back by the teacher review (queue tasks 316/319/322) because
the picture contradicted the figure spec stored beside it. All four were the engine dropping a key it was given:

- `geometry` standalone `angle`: `arc` is read. `"reflex"` takes the long way round (large-arc flag), and
  `"full_circle"` sweeps a whole turn from ray `a` back to itself. Every arc used to be the minor angle, so a
  reflex angle drew obtuse and a whole turn (`a == b`) drew as a bare line. Each arc sits in
  `<g data-angle="<label>" data-deg="<swept degrees>">`, which the test reads.
- `money`: an item's `label` (the letter an option points at, or a name like "Bunty") is drawn above the piece.
  It was dropped, so "which one is the note? P / Q / R" showed three unlettered pieces. Not drawn: a name that
  repeats the value ("25 Cent" on the 25 coin), or a name when only one piece is named (it would be the answer,
  not a handle).
- `base_ten`: `items` (2-4 numbers, each with a `label`) draws one mat per number, side by side under its letter,
  stacked by default so each draws bigger. It was ignored: only the top-level number was drawn, with the letters
  the author put in `labels` as its column heads. A `labels` map that reuses an item letter falls back to the
  language's own heads.

The quiz lane's own check (`bot/shared/services/quiz/transcript-quiz-figure.js` `figureEmptyReason`, not vendored)
also refuses an angle with a ray of no length unless it is a whole turn.
Test: `tests/quiz/picture-maker-draws-its-spec.test.js` (the four live specs verbatim): 9 red before, green after.
Redraw of the stored pictures: `06_Logs & Misc/Investigations/workspace/pk-ict/assessments/bd-cu8noh.2-quiz-answer-keys-319/workbench/pictures340/`.

**LOCAL-ONLY divergence** until upstream `lp_html/diagrams/types/` carries it.

### 3.46 Worked and faded examples pack one step at a time — `lib/template.js` `blockAtoms()` (2026-12-04, bd-3w7nv)

`worked_example` and `faded_example` with two or more steps are one packing atom per step, on the
v8.1 YOU-DO `practice` precedent. Tag and prompt are glued to step 1; the result or answer rides with
the last step; `<ol start>` keeps the numbering; `.exq.more` / `.exq.cont` (and `sp: 0`) join the pieces
into one box. Why: on the G4 Ch9 corpus these were the tallest unsplittable atoms (faded_example median
1,166 chars, max 2,141), and one that did not fit moved whole and stranded the rest of the page.
Measured on `tests/lp612/__fixtures__/travel_poem_main_21nov.lp.json`: teach pages 5 → 4 (it was over the
hard cap of 4), mean fill 82% → 89%; `v9_gate_base` unchanged. The same edit is made upstream in the
skill's `lp_html/lib/template.js`.

### 3.47 A grid whose cells hold words prints no fraction readout — `diagrams/types/grid.js` (2026-12-16, bd-zrdvmi.41.1)

The auto legend (`k/t = k/t% = 0.k`) is for number grids: hundred squares, arrays, area models. A grid
whose cells hold words is a labelled table, and the readout under it is nonsense: Grade 7 General
Science p.84 printed "1/2 = 50% = 0.5" under its "Dilute — less solute | Concentrated — more solute"
board grid (ICT feedback sheet, Lesson Plans (6 - 12) row 10). The auto legend is now skipped when any
`cellText` holds a run of two or more Latin or Urdu letters. Digits in cells (area models) keep it, and
an author's own `legend` is always printed. Test: `tests/lp-v9/grid-word-cells-legend.test.js` (5; red on
the old file for the two word grids). Not yet upstream: a re-vendor must carry it.

### 3.48 LABELACT knows the verbs of a computer lesson — `lint_lp.js` `LABELACT_EN` (2027-01-02, bd-zrdvmi.135)

A board step must open with an instruction, and the English list had no word for using a computer. 26 of
175 stored Computer Science plans (grades 6-12, English) carried a refused step, most of them real
instructions: "Press Step to run one line.", "Open the table and set its border attribute.", "Indent, then
write: num = 1". Added: press, open, close, click, type, choose, select, save, run, drag, define, set,
indent, attach, call, print. Several are nouns too, so one followed by "=", ":", "→" or "of" is still
refused as a label. ICT feedback sheet, Lesson Plan row 858. Test: `tests/lp612/labelact.test.js`. Not
yet upstream: a re-vendor must carry it.

## 4 · What was ported (not vendored) from the Python

`bot/shared/services/lp612-author.service.js` ports the control flow of
`lp_author/author_lp.py::author()`, and `lp612-pagetruth.service.js` ports
`lp_author/retrieve.py`. Ported faithfully:

* the prompt shape (`build_user_prompt` + `compact_pagetruth`), with the brief as the system
  message;
* one author call, **one retry** when the response carries no JSON;
* the same for the revision call — the asymmetry that cost a pilot two of its three rounds;
* the JSON extraction ladder: fence strip → **backslash repair before parsing** (a raw `\frac`
  parses "successfully" into a form feed and silently destroys the formula) → parse →
  balanced-brace scan;
* per round: schema validate **then** the vendored `lint()`, **in process**;
* the revision prompt's preamble verbatim, including *"OVERSHOOT the cut by about 10%"*;
* **a worse candidate is rejected but the ladder CONTINUES** — a bad round costs the round,
  never the climb — and an unparseable or blown-up round costs the same.

**Not ported, on purpose:**

* the judge (§3.5);
* `pick_backend()` — every call goes through `bot/shared/services/llm-client.js` (OpenRouter),
  never a raw HTTP call, never the Anthropic API directly. The model comes from the caller,
  defaulted by `resolveAuthorModel()` from `LP_AUTHOR_MODEL`;
* `_literal_eval_object()` — the repair for a response that comes back as a **single-quoted
  Python dict**. It is `ast.literal_eval` behind a round-trip guard, and Node has no safe
  equivalent (`eval` is not one). A response in that shape therefore costs an attempt and then a
  round, exactly as an unparseable response does. **This is a real, if narrow, capability loss;
  it is the one repair upstream added after it cost a pilot its whole ladder.**
* writing `<stem>.raw.txt` / `.rejected-rN.json` artefacts to disk — the raw text of every
  attempt is logged instead (`logToFile`), because a worker has no per-lesson output directory;
* `--revise-only`, `--fix`, the spend ledger, and the fleet dispatcher.

---

## 5 · Known coverage gaps

* **Upstream's own suites do not run here.** `lp_html/test/` (the renderer/lint contract, the
  v9 gate cases, the truncation and paint-level gates) and `test_lp_author.py` were not
  vendored. `tests/lp612/` covers *these services*, not the pipeline's internals. A re-vendor is
  therefore only as safe as §6's procedure makes it — run upstream's suites **upstream**.
* **The root Jest suite stubs `ajv`, `katex` and `openchemlib`** (`tests/__mocks__/`), because
  CI runs it before `bot/ npm ci`. The ajv stub is a deliberate *subset* validator and can only
  be more permissive than real ajv; the katex stub does not typeset. A green schema/lint result
  in the root suite means "structurally plausible", not "the canon gate passed".
* **Nothing here has been rendered on Linux** (§3.2).

---

## 6 · Re-vendoring procedure

Do this when the skill's pipeline updates — never edit a vendored file to chase a fix that
belongs upstream.

1. **Fix it upstream first**, and run upstream's own suites there:
   `cd <skill>/scripts/lp_html && npm install && npm test`, and
   `cd ../lp_author && python3 -m pytest test_lp_author.py`.
2. **Diff before you copy** — this is the step that catches a divergence someone added here
   without an entry in §3:
   ```
   diff -ru <skill>/scripts/lp_html/lib  bot/vendor/lp-v9/lib
   diff -u  <skill>/scripts/lp_html/lint_lp.js  bot/vendor/lp-v9/lint_lp.js
   diff -u  <skill>/scripts/lp_html/render_lp.js  bot/vendor/lp-v9/render_lp.js
   diff -ru <skill>/scripts/lp_html/diagrams/lib  bot/vendor/lp-v9/diagrams/lib
   diff -ru <skill>/scripts/lp_html/diagrams/types  bot/vendor/lp-v9/diagrams/types
   ```
   Expect **exactly** the §3 divergences and nothing else. Anything else is either an
   undocumented local edit (document it or drop it) or upstream drift you are about to take.
3. **Copy** the §1 table's paths. Do not copy `node_modules/`, `.venv/`, `out/`, `.figcache/`,
   `samples/`, `test/`, or the `package*.json`.
4. **Re-apply the §3 divergences** to the files that carry them — today `lib/fonts.js` and
   `render_lp.js`. Keep the `VENDOR DIVERGENCE` comments; they are how the next person finds
   them.
5. **Reconcile the deps.** If upstream's `lp_html/package.json` or `diagrams/package.json` gained
   a dependency, add it to `bot/package.json` **and** stub it in `tests/__mocks__/` + wire the
   stub in `tests/jest.config.js` in the same change — the root suite runs before `bot/ npm ci`,
   so an unstubbed new dep kills whole suite files.
6. **Check the schema version.** If `schema/lp_doc.schema.json`'s `template_version` or
   `schema_version` const moved, the author brief, the author service's prompt and any stored
   `lp_doc` rows move with it. A schema bump is a migration, not a copy.
7. **Run** `npx jest --config tests/jest.config.js tests/lp612 --forceExit`, then the repo's
   baseline gate (`npm test`).
8. **Update §1's vendoring date** and add anything new to §3.

> **Partial re-vendor, round 5 (early-years figure types).** Eight NEW type modules
> (`diagrams/types/{word_blank,count_objects,count_frame,clock,pattern,match,money,compare_size}.js`),
> one NEW shared library (`diagrams/lib/pictogram.js`), one NEW asset directory
> (`diagrams/assets/pictograms/` — 207 line-art glyphs + `index.json` + `sources.json` +
> `build_pictograms.js` + `LICENSE.txt` + `ATTRIBUTION.md`), and edits to THREE existing files
> (`diagrams/types_manifest.json`, `diagrams/types/atom.js`, `diagrams/types/ray_diagram.js`).
> Fixed upstream first, then copied byte-for-byte; `diff` against the upstream copy is empty for
> every file listed. **No new §3 divergence** — everything here is upstream too.
>
> **Why.** The engine's twenty types are the 6-12 lesson-plan roster: they draw quantity, structure
> and process. A grade 1-2 phonics, spelling, counting, time, money, pattern or matching lesson could
> reach none of them, so a picture question at that age was impossible. The eight new types are that
> stage, drawn from the engine's own primitives over a vendored open-licence pictogram set.
>
> **The pictogram set.** 207 line-art glyphs from **OpenMoji 15.0.0** (the *black* variant), used
> under **CC BY-SA 4.0**. `LICENSE.txt` and `ATTRIBUTION.md` ship beside them, `index.json` records
> every glyph's hexcode, annotation and author, and `lib/pictogram.js` writes the attribution into
> each figure's own `<desc>` so the credit travels with a picture that is delivered as a bare PNG.
> The set was chosen by intersecting the concrete nouns of the K-5 and Punjab 1-5 curriculum
> segmentations with what OpenMoji actually has — never from memory. Rebuild with
> `node diagrams/assets/pictograms/build_pictograms.js`; `_raw/` (the fetch cache and the 2 MB
> upstream metadata) is gitignored, so the build is reproducible but the repo carries only the
> normalised 860 kB. The normalisation steps and the reason for each are documented at the top of
> that script — in particular `data-ov="skip"` on every drawn element, because a glyph's internal
> strokes are art and must not be read by `checkOverlaps` as rules crossing a label.
>
> **The two edits to existing types are a BUG FIX that the lesson-plan lane wants too.** `atom.js`
> and `ray_diagram.js` write a sentence of their own when the author gives no caption, and those
> sentences (plus the ray diagram's `Object` / `Image` labels) were English whatever `lang` said — so
> an Urdu page carried an English sentence under an otherwise Urdu picture. They now follow the
> figure's language; symbols, Z, shells, distances, magnification and the F / 2F handles stay Latin
> and LTR in both, as a Pakistani Urdu-medium textbook prints them. `ray_diagram.js`'s `halo()` also
> stopped computing its own label plate: its Urdu arithmetic did not match `_urduText`'s, so the
> plate was narrower than the label and every Urdu ray diagram reported six collisions the moment its
> labels stopped being English. It now uses `svg.plateText`, which is the engine's own rule — no type
> module may compute a label extent of its own.
>
> Tests: `tests/quiz/transcript-quiz-figure-early-years.test.js` (44),
> `transcript-quiz-figure-language-labels.test.js` (8),
> `transcript-quiz-figure-adaptive-scale.test.js` (25),
> `transcript-quiz-early-years-gating.test.js` (13) — all through the quiz lane's own
> `renderFigureSvg`, so a red run proves the **vendored** copy is what changed. Red was confirmed for
> each by restoring the pre-patch file and re-running.

- **`lint_lp.js` — RELIGIOUS_MARKS no longer demands ﷺ after a `محمد` that opens another person's compound name** (bd-gyrg8, 2026-09-11). Added `isCompoundGivenName()` next to `PROPHET_RE`. Applied upstream in the same change, so a straight re-vendor keeps it.
