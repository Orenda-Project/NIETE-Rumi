'use strict';
/**
 * The web lane can make the grades 1–5 goal plans GOAL17, GOAL18 and GOAL20 name (bd-kbo9h0.31.14).
 *
 * A grades 1–5 plan, from a learning goal too, is a rewrite of the stored plan script of the book day under the goal
 * (bot lp-k5-own-source: niete_lp_asset_sources). The lane's seed keeps scripts for a few maths days only, so on the
 * web lane POST /lp612/own answered 404 for those goals and no plan could be made. .claude/qa/web/flows/lessons-goal.cjs
 * inserts the sandbox's own rows for those days (k5-goal-day-scripts.json). Pinned here statically (no database):
 *   1. every row fits niete_lp_asset_sources as the baseline dump creates it, with every column present (json_populate
 *      gives NULL, not the default, for a missing key);
 *   2. each day the scenarios make a plan over has a script the product would start from (lp-k5-own-source's rule:
 *      an I-Do, and a v9/v10 digest has its source document beside it);
 *   3. the insert leaves a version the run already has alone (any conflict: the table has a second unique key).
 */
const fs = require('fs');
const path = require('path');
const { REPO } = require('./test-seam-gates-lib');

const Goal = require('../../.claude/qa/web/flows/lessons-goal.cjs');
const rows = () => JSON.parse(fs.readFileSync(Goal.SCRIPTS, 'utf8')).rows;

function baselineCols() {
  const m = /CREATE TABLE public\.niete_lp_asset_sources \(\n([\s\S]*?)\n\);/.exec(fs.readFileSync(path.join(REPO, 'supabase/baseline/schema.sql'), 'utf8'));
  if (!m) throw new Error('schema.sql has no CREATE TABLE public.niete_lp_asset_sources');
  const cols = {};
  for (const line of m[1].split('\n')) {
    const c = /^\s+(\w+) (.+?),?$/.exec(line);
    if (c && c[1] !== 'CONSTRAINT') cols[c[1]] = { notNull: / NOT NULL/.test(c[2]), hasDefault: / DEFAULT /.test(c[2]) };
  }
  return cols;
}

describe('the web lane seeds the stored plan scripts of the goal plans it makes', () => {
  test('every row fits niete_lp_asset_sources as the baseline dump creates it', () => {
    const cols = baselineCols();
    const required = Object.entries(cols).filter(([, c]) => c.notNull && !c.hasDefault).map(([n]) => n);
    expect(rows().length).toBeGreaterThan(0);
    for (const r of rows()) {
      expect([r.asset_id, Object.keys(r).filter((k) => !cols[k])]).toEqual([r.asset_id, []]);
      expect([r.asset_id, Object.keys(cols).filter((k) => !(k in r))]).toEqual([r.asset_id, []]);
      expect([r.asset_id, required.filter((k) => r[k] == null)]).toEqual([r.asset_id, []]);
    }
  });

  test('each day a scenario makes a goal plan over has a script the product would start from', () => {
    expect(Goal.SCRIPT_DAYS).toEqual(['grade_5_english_ch13_seg7', 'grade_3_english_ch3_seg1', 'grade_4_urdu_ch6_seg1']);
    const usable = (r) => r.slide_script && r.slide_script.iDo
      && (!(r.verified === 'v9_html' || (r.slide_script.meta && r.slide_script.meta.source === 'v9_html')) || !!r.source_url);
    for (const day of Goal.SCRIPT_DAYS) expect([day, rows().some((r) => r.lesson_id === day && usable(r))]).toEqual([day, true]);
  });

  test('every v9 version kept has a source document the lane\'s file store can serve', () => {
    for (const r of rows().filter((x) => x.verified === 'v9_html')) {
      expect([r.lesson_id, r.version_stamp, Goal.SERVED_HTML.includes(String(r.source_url).split('/').pop())]).toEqual([r.lesson_id, r.version_stamp, true]);
    }
  });

  test('the insert leaves a version the run already has alone', () => {
    const sql = Goal.scriptsSql([{ asset_id: 'a', lesson_id: "it's" }]);
    expect(sql).toMatch(/^insert into public\.niete_lp_asset_sources select \* from json_populate_recordset\(null::public\.niete_lp_asset_sources, /);
    expect(sql).toMatch(/on conflict do nothing;\n$/);
    expect(sql).toContain('"lesson_id":"it\'s"');
  });
});
