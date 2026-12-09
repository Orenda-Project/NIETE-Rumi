// child-assess-coach — web-lane driver for tests/features/web/child-assess-coach.feature: the coach app's Learning assessment and Results
// (portal/src/portal/pages/LeaderAssess*.tsx) as the demo coach (bd-q8wt5e.41).
// The spec is the source of the TABLE below: one row per scenario, in spec order, id + title verbatim (W10 / validate_specs
// E-WEB-NOCODE hold the two together). The code lives in child-assess-coach/*.cjs, one part per area, each exporting
// `runs: { CTnnn: async (page, ctx) => evidence }` and optionally `order: { CTnnn: n }` (switch groups run together: an
// OFF costs the server's 60 s hold). A run returns { blocked: '<why>' } when THIS lane cannot prove the scenario — BLOCKED,
// never hidden; a scenario with no code in any part is BLOCKED as 'no driver code yet'. Set-up: lib.cjs.
// Regenerate the table from the spec with: python3 .claude/qa/web/features/child-assess-coach/table.py
'use strict';
const fs = require('fs');
const path = require('path');

const PARTS_DIR = path.join(__dirname, 'child-assess-coach');
const runs = {}, order = {};
for (const f of fs.readdirSync(PARTS_DIR).filter((x) => x.endsWith('.cjs') && x !== 'lib.cjs').sort()) {
  const part = require(path.join(PARTS_DIR, f));
  for (const [id, fn] of Object.entries(part.runs || {})) {
    if (runs[id]) throw new Error('child-assess-coach: ' + id + ' is implemented twice (' + f + ')');
    runs[id] = fn; order[id] = (part.order || {})[id] || 0;
  }
}
const notYet = (id) => async () => ({ blocked: 'no driver code yet for ' + id });

// ── the table: spec order, id and title verbatim ─────────────────────────────────────────────────────────────────────
const TABLE = [
  { id: 'CT175', title: 'With sa_per_visit at 3, a new visit lists 3 children and 2 alternates' },
  { id: 'CT176', title: 'A list drawn before sa_per_visit changes keeps its size, and without the switch nothing changes' },
  { id: 'CT177', title: 'The visit clock is 20 minutes a child on a list drawn at 3, and 45 minutes on any other list' },
  { id: 'CT178', title: 'With sa_r19_practice_first on, the practice school comes first in the coach\'s school lists' },
  { id: 'CT182', title: 'A session\'s Results show, per subject, where the child reached, the level, and why the subject stopped' },
  { id: 'CT183', title: 'The results dashboard\'s sub-region and school table gains a Level column per subject' },
  { id: 'CT251', title: 'With sa_r28_mcq on, a child served a 5-question story is read out of 5, never 6' },
  { id: 'CT286', title: 'With sa_r28_mcq on, a tapped MCQ the reading floor withheld reads \'Not counted\' on Results, with no guessing line' },
  { id: 'CT208', title: 'the round-28 tapped tasks carry their own labels and rows on Results and the dashboard, never merged with the old ones' },
  { id: 'CT243', title: 'the dashboard\'s \'reading with comprehension\' is reported per form, spoken and tapped, never one pooled share' },
  { id: 'CT244', title: 'every tapped score says how many children reach it by guessing alone, and the picker says how often children tapped before the sound' },
  { id: 'CT305', title: 'At a Gilgit-Baltistan school with nobody on its roster, the coach adds the first child and the day\'s list opens with them' },
  { id: 'CT313', title: 'On the coach\'s second visit to a Gilgit-Baltistan school, \'Add a child\' opens the day\'s list again' },
  { id: 'CT315', title: 'At an ICT school with nobody on its roster in a grade, the Learning Assessment is exactly as before' },
  { id: 'CT311', title: 'A Gilgit-Baltistan school with children on its roster keeps the draw first: a 1-child list never replaces the drawn list' },
  { id: 'CT98', title: 'A user on sa_any_school sees every live school with its EMIS and sector, and opens today\'s list at one they are not linked to' },
  { id: 'CT99', title: 'Without sa_any_school, or at a test or closed school, nothing changes' },
  { id: 'CT101', title: 'With sa_dash_filters on, the results dashboard\'s read carries each session\'s mode, coach and stops' },
  { id: 'CT102', title: 'With sa_dash_filters on, each session says whether its child came from the random draw or was added' },
  { id: 'CT325', title: 'With sa_r29_story_read_on on, a session\'s Results show the story questions scored two ways' },
  { id: 'CT326', title: 'With sa_r29_story_read_on off, a session\'s Results show one comprehension score, as today' },
];

const scenarios = TABLE.map(({ id, title }, i) => ({ id, title, run: runs[id] || notYet(id), _i: i }))
  .sort((a, b) => ((order[a.id] || 0) - (order[b.id] || 0)) || (a._i - b._i))
  .map(({ id, title, run }) => ({ id, title, run }));

module.exports = { feature: 'child-assess-coach', spec: 'tests/features/web/child-assess-coach.feature', scenarios };
