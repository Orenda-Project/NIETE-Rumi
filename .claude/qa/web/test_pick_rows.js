#!/usr/bin/env node
/* test_pick_rows.js — the child-assess-engine picker/MCQ runs set the switches they wait for (bd-kbo9h0.31.17).
 *
 * Run: node .claude/qa/web/test_pick_rows.js
 *
 * The local database is a sandbox copy whose tier serves sa_back_button, sa_r9_skip_instructions and sa_r9_question_time
 * ON. pickRun's default predicate (noExtra) waits for all three OFF; before this fix it never turned them off, so every
 * such run failed with "the served battery … did not follow the switches … within 100 s" (run
 * 20261204-062952-dfc52bc-mock-web). This drives pickRun itself with withSwitches stubbed at the database edge and checks
 * the rows it asks for.
 *
 * Red-first: fails while pickRun passes only ON + the run's own rows.
 */
const assert = require('assert');
const path = require('path');
const L = require(path.join(__dirname, 'features', 'child-assess-engine', 'lib.cjs'));
const P = require(path.join(__dirname, 'features', 'child-assess-engine', '_pick-lib.cjs'));

let failed = 0;
const t = async (name, fn) => { try { await fn(); console.log('  ok    ' + name); } catch (e) { failed++; console.log('  FAIL  ' + name + '\n        ' + e.message); } };

// the seed's served ui (the three tier switches ON), with the picker task
const seedBattery = { ui: { rdf_manual: true, r28_letter_pick: true, r28_mcq: true, back_button: true, r9_skip_instructions: true, r9_question_time: true }, tasks: [{ id: 'ur.letter_pick10', kind: 'pick' }] };
// the same battery once the three rows are OFF
const offBattery = { ui: { rdf_manual: true, r28_letter_pick: true, r28_mcq: true }, tasks: seedBattery.tasks };

async function rowsOf(o) {
  const real = L.withSwitches;
  let seen = null;
  L.withSwitches = async (ctx, rows, until) => { seen = { rows, until }; return 'ran'; };
  try { await P.pickRun({}, {}, o, async () => 'fn'); } finally { L.withSwitches = real; }
  return seen;
}

(async () => {
  await t('default predicate: the three tier switches are turned OFF, and the wait can then end', async () => {
    const s = await rowsOf({ manual: true });
    for (const k of ['sa_back_button', 'sa_r9_skip_instructions', 'sa_r9_question_time']) {
      assert.ok(k in s.rows && s.rows[k] === null, k + ' not turned off: ' + JSON.stringify(s.rows));
    }
    assert.strictEqual(s.rows.sa_r28_letter_pick, true);
    assert.strictEqual(s.until(seedBattery), false, 'the wait should not end on the seed battery');
    assert.strictEqual(s.until(offBattery), true, 'the wait should end once the three are off');
  });
  await t('a row the run names wins over the default OFF', async () => {
    const s = await rowsOf({ rows: { sa_r9_skip_instructions: true }, pred: () => true });
    assert.strictEqual(s.rows.sa_r9_skip_instructions, true);
  });
  await t('a run with its own predicate gets no extra rows', async () => {
    const s = await rowsOf({ rows: { sa_r28_mcq: true }, pred: () => true });
    assert.ok(!('sa_back_button' in s.rows), JSON.stringify(s.rows));
  });
  await t('the switch-OFF leg turns off every switch the battery route reads, not only the tier fixture\'s', async () => {
    assert.strictEqual(typeof P.offRows, 'function', 'no offRows: the OFF leg used the tier fixture alone');
    const { SWITCHES } = require(path.join(__dirname, '..', '..', '..', 'dashboard', 'routes', 'sa-battery-switches.js'));
    const rows = P.offRows();
    const left = Array.from(new Set(Object.values(SWITCHES))).filter((k) => k !== 'sa_rdf_manual' && k !== 'sa_rdf_w3_forms' && rows[k] !== null);
    assert.deepStrictEqual(left, [], 'switches the route reads but the OFF leg leaves alone');
    assert.ok(rows.sa_r20_silence_stop === null && rows.sa_r28_check_fit === null, 'seed-only switches stay on');
    assert.strictEqual(rows.sa_rdf_manual, true);
    assert.ok(rows.sa_voice_v4 === null && rows.sa_voice_v2 === null, 'the voice versions re-point clip paths and must be off');
  });
  await t('a failed clip\'s rule never fails the next clip played on the same (reused) audio element', async () => {
    // P.INIT run against a stand-in HTMLMediaElement: the element last played the failed clip (currentSrc), now given another
    const played = [];
    class Media { play() { played.push(this.src); return Promise.resolve(); } addEventListener() {} }
    global.HTMLMediaElement = Media; global.window = { __fail: { 'story.mp3': { okFirst: 0 } } }; global.location = { origin: 'http://x' };
    try {
      P.INIT();
      const el = new Media(); el.currentSrc = 'http://x/sa/v5/ur/story.mp3'; el.src = 'http://x/sa/v5/ur/answer2.mp3';
      el.play();
      assert.strictEqual(played[0], 'http://x/sa/v5/ur/answer2.mp3', 'the next clip was swapped for a missing one: ' + played[0]);
      const el2 = new Media(); el2.src = 'http://x/sa/v5/ur/story.mp3'; el2.play();
      assert.ok(/e2e-missing/.test(played[1]), 'the failed clip itself still fails: ' + played[1]);
    } finally { delete global.HTMLMediaElement; delete global.window; delete global.location; }
  });
  if (failed) { console.log(failed + ' failed'); process.exit(1); }
  console.log('all passed');
})();
