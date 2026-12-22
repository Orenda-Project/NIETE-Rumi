#!/usr/bin/env node
/* test_coach_seed.js — child-assess-coach/_lib.cjs seed() writes the draw a spec names (bd-kbo9h0.31.25).
 *
 * Run: node .claude/qa/web/test_coach_seed.js        (COACH_LIB=<path> tests another copy of _lib.cjs)
 *
 * CT102 needs a session whose child was added on the spot: the dashboard reads that from the draw's algo_version
 * ('ctd-added-on-spot-v1', draw/index.js addChild). A drawn row's columns cannot be updated afterwards (the database's
 * child_test_draws_keep_rank trigger), so seed() must write it at insert: spec.algo, default the seed's own
 * 'e2e-seed-v1'. This drives seed() itself with ctx.sql stubbed at the database edge and reads the INSERT it sends.
 *
 * Red-first: fails while seed() writes 'e2e-seed-v1' whatever the spec says.
 */
const assert = require('assert');
const path = require('path');
const X = require(process.env.COACH_LIB || path.join(__dirname, 'features', 'child-assess-coach', '_lib.cjs'));

let failed = 0;
const t = async (name, fn) => { try { await fn(); console.log('  ok    ' + name); } catch (e) { failed++; console.log('  FAIL  ' + name + '\n        ' + e.message); } };

// the run's database, stubbed: every SELECT seed() makes answers one row; every INSERT is kept
function fakeCtx() {
  const sent = [];
  let n = 0;
  return {
    sent,
    sql: async (text) => {
      sent.push(text);
      if (/^select id from users/i.test(text)) return 'coach-1';
      if (/from schools where name/i.test(text)) return 'school-1';
      if (/from classes c join class_enrollments/i.test(text)) return 'class-1|student-1';
      if (/returning id/i.test(text)) return 'row-' + (++n);
      return '';
    },
  };
}
const drawInsert = (sent) => sent.find((s) => /^insert into child_test_draws/i.test(s)) || '';

(async () => {
  await t('a spec\'s algo is written on its draw (a child added on the spot)', async () => {
    const ctx = fakeCtx();
    await X.seed(ctx, [{ grade: 3, algo: 'ctd-added-on-spot-v1', blocks: [] }]);
    assert.ok(drawInsert(ctx.sent).includes("'ctd-added-on-spot-v1'"), 'the draw INSERT: ' + drawInsert(ctx.sent).slice(0, 300));
    assert.ok(!drawInsert(ctx.sent).includes("'e2e-seed-v1'"), 'the draw still names the seed\'s own algo');
  });
  await t('with no algo the draw is the seed\'s own, as before', async () => {
    const ctx = fakeCtx();
    await X.seed(ctx, [{ grade: 3, blocks: [] }]);
    assert.ok(drawInsert(ctx.sent).includes("'e2e-seed-v1'"), 'the draw INSERT: ' + drawInsert(ctx.sent).slice(0, 300));
  });
  if (failed) { console.log('\ntest_coach_seed: ' + failed + ' failure(s)'); process.exit(1); }
  console.log('\ntest_coach_seed: all passed');
})();
