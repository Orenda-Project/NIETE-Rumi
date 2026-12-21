'use strict';
/* niete_lp_k5_scripts.cjs — real K-5 slide scripts for the Urdu and Science lessons the quiz scenarios name, which the
 * mock lane's seed lacks (bd-kbo9h0.31.29).
 *
 * The lane seed keeps niete_lp_asset_sources rows for maths lessons only, so no Urdu or Science lesson could be made
 * into a quiz there (lesson-plan L118 L119 L121 L122 L125, language LANG27 LANG28). The lesson ASSETS are in the seed
 * (every version); only their scripts are missing. The committed fixture
 * .claude/qa/fixtures/whatsapp/niete/quiz/lp-k5-scripts.json holds the SANDBOX's own source rows for the exact served
 * versions listed in LESSONS, copied read-only by `node .claude/qa/shared/niete_lp_k5_scripts.cjs pull` (needs
 * `railway login`). Lesson content only: no teacher, child or school data is read.
 *
 * seedScript(LS, lessonId) puts that version's row into the RUN's own database (LS = niete_lane_seed laneClient, which
 * refuses any other), under the asset id the run's database gives that exact version, and returns what the driver
 * hands to took(): { asset_id, version_stamp, content_hash, seeded, cleanup }. A row already there is left alone.
 *
 * Test: node .claude/qa/shared/test_niete_lp_k5_scripts.js
 */
const fs = require('fs');
const path = require('path');

const FIXTURE = path.join(__dirname, '..', 'fixtures', 'whatsapp', 'niete', 'quiz', 'lp-k5-scripts.json');
const QA_SOURCE = 'qa-e2e-lane-seed';
// The served versions whose scripts are copied: each one the sandbox holds a script for and the lane seed holds the
// asset of. v10card_14Oct is a real served v10 card render; sci_fix_q426_29Nov is the current science one;
// v8u-20260816T2311 is the August plan the lesson-plan A/B trial's group A is served (lp-ab-ch310, L106).
// The first entry of a lesson is its default.
const SCRIPTS = [
  { lesson_id: 'grade_3_urdu_ch5_seg5', version_stamp: 'v10card_14Oct', why: 'L121 L122 L125 LANG27 LANG28 (Grade 3 Urdu "واحد اور جمع", the بہار → بہاریں lesson)' },
  { lesson_id: 'grade_3_urdu_ch5_seg5', version_stamp: 'v8u-20260816T2311', why: 'L106 (the August plan of a Grade 1-5 chapter 3-8 lesson)' },
  { lesson_id: 'grade_4_urdu_ch5_seg1', version_stamp: 'v10card_14Oct', why: 'L119 (a Grade 4 Urdu lesson)' },
  { lesson_id: 'grade_5_general_science_ch1_seg3', version_stamp: 'sci_fix_q426_29Nov', why: 'L118 (a Grade 5 Science lesson)' },
];
const LESSONS = Object.fromEntries([...SCRIPTS].reverse().map((e) => [e.lesson_id, e]));   // lesson → its default entry

function load(file = FIXTURE) { return JSON.parse(fs.readFileSync(file, 'utf8')); }
/** The fixture row for a lesson (its default version, or `version`), or null. */
function rowFor(lessonId, fx = load(), version = null) {
  const v = version || (LESSONS[lessonId] || {}).version_stamp;
  return (fx.rows || []).find((r) => r.lesson_id === lessonId && (!v || r.version_stamp === v)) || null;
}

/** Seed the lesson's script into the run's database; throws with the concrete missing piece. */
async function seedScript(LS, lessonId, fx = load(), { version = null } = {}) {
  const r = rowFor(lessonId, fx, version);
  if (!r) throw new Error('no fixture script for ' + lessonId + (version ? ' ' + version : '') + ' in ' + path.basename(FIXTURE));
  const [a] = await LS.get(`niete_lp_assets?lesson_id=eq.${lessonId}&version_stamp=eq.${encodeURIComponent(r.version_stamp)}&asset_kind=eq.lesson&select=id,version_stamp,content_hash&limit=1`);
  if (!a) throw new Error('the lane seed has no ' + lessonId + ' ' + r.version_stamp + ' lesson asset');
  if (a.content_hash !== r.content_hash) throw new Error(lessonId + ' ' + r.version_stamp + ': the lane asset hash ' + a.content_hash + ' is not the fixture\'s ' + r.content_hash);
  const have = await LS.get(`niete_lp_asset_sources?asset_id=eq.${a.id}&select=asset_id`);
  if (!have.length) {
    await LS.insert('niete_lp_asset_sources', [{ asset_id: a.id, lesson_id: lessonId, version_stamp: r.version_stamp, content_hash: r.content_hash,
      slide_script: r.slide_script, source_url: QA_SOURCE, verified: r.verified || 'qa' }]);
  }
  return { asset_id: a.id, version_stamp: a.version_stamp, content_hash: a.content_hash, seeded: !have.length,
    cleanup: () => (have.length ? Promise.resolve() : LS.del(`niete_lp_asset_sources?asset_id=eq.${a.id}&source_url=eq.${QA_SOURCE}`)) };
}

// --- pull: refresh the fixture from the sandbox, read-only (a maintainer's step; needs `railway login`) -------------
function pull() {
  const { execFileSync } = require('child_process');
  const { sandboxUrl } = require(path.join(__dirname, '..', 'web', 'flows', 'lessons-seed.cjs'));
  const url = sandboxUrl();
  const q = (s) => "'" + String(s).replace(/'/g, "''") + "'";
  const where = SCRIPTS.map((e) => '(lesson_id = ' + q(e.lesson_id) + ' and version_stamp = ' + q(e.version_stamp) + ')').join(' or ');
  const rows = JSON.parse(execFileSync('psql', [url, '-X', '-Atc', 'select coalesce(json_agg(json_build_object(\'lesson_id\', lesson_id, \'version_stamp\', version_stamp, '
    + '\'content_hash\', content_hash, \'verified\', verified, \'slide_script\', slide_script) order by lesson_id, version_stamp), \'[]\') from public.niete_lp_asset_sources where ' + where],
  { encoding: 'utf8', maxBuffer: 64 << 20, env: { ...process.env, PGOPTIONS: '-c default_transaction_read_only=on' } }).trim() || '[]');
  fs.mkdirSync(path.dirname(FIXTURE), { recursive: true });
  fs.writeFileSync(FIXTURE, JSON.stringify({ _comment: 'The sandbox\'s niete_lp_asset_sources rows (slide scripts, lesson content only) for '
    + SCRIPTS.map((e) => e.lesson_id + ' ' + e.version_stamp).join(', ') + ', read ' + new Date().toISOString().slice(0, 10)
    + ' by .claude/qa/shared/niete_lp_k5_scripts.cjs pull. Seeded into the mock lane\'s run database by seedScript(). Guard: .claude/qa/shared/test_niete_lp_k5_scripts.js.', rows }, null, 1) + '\n');
  console.log('wrote ' + rows.length + ' rows → ' + path.relative(process.cwd(), FIXTURE));
}

module.exports = { FIXTURE, SCRIPTS, LESSONS, QA_SOURCE, load, rowFor, seedScript };
if (require.main === module) {
  if (process.argv[2] === 'pull') pull();
  else { console.error('usage: node .claude/qa/shared/niete_lp_k5_scripts.cjs pull   (refresh the fixture from the sandbox, read-only)'); process.exit(2); }
}
