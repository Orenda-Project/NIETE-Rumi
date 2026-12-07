#!/usr/bin/env node
// test_niete_sa_dashboard_seed — guards the web lane's results-dashboard and Gilgit-Baltistan seed (bd-kbo9h0.31.16):
// the fixture copied from the sandbox stays free of anything about a child, still carries what leader-portal
// LP07-LP11/LP33/LP30/LP31 read, and re-points onto the demo network without breaking a unique index; and the
// leader-portal driver seeds it rather than reporting the demo data empty. No database: pure checks on the files.
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const S = require('./niete_sa_dashboard_seed.cjs');

let failed = 0;
function t(name, fn) {
  try { fn(); console.log('  ok    ' + name); } catch (e) { failed++; console.log('  FAIL  ' + name + '\n        ' + e.message); }
}
const fx = S.load();
const TASK = /^[a-z]{2}\.[a-z0-9_]{1,40}$/;
const STOPS = ['back', 'end_section', 'end_test', 'restart', 'silence_repeat', 'incomplete_move_on'];
const withTask = new Set(fx.blocks.filter((b) => TASK.test(b.block)).map((b) => b.session_id));
const drawOf = new Map(fx.draws.map((d) => [d.id, d]));
const events = (s) => ((s.device || {}).events || []);

console.log('niete_sa_dashboard_seed — fixture');
t('no person, place, visit or device id is copied', () => {
  for (const s of fx.sessions) {
    for (const k of ['coach_user_id', 'school_id', 'class_id', 'student_id', 'visit_id', 'visit_key', 'client_session_id']) assert(!(k in s), 'session ' + s.id + ' carries ' + k);
    assert(['a', 'b'].includes(s.coach), 'session ' + s.id + ' names coach ' + s.coach);
  }
  for (const d of fx.draws) for (const k of ['school_id', 'class_id', 'student_id', 'history', 'roll_number']) assert(!(k in d), 'draw ' + d.id + ' carries ' + k);
});
t('no transcript, recording, photo or anything a child said', () => {
  for (const b of fx.blocks) {
    for (const k of ['transcript', 'audio_r2_key', 'audio_r2_keys', 'photo_r2_key']) assert(!(k in b) || b[k] === null, 'block ' + b.id + ' carries ' + k);
    const heard = JSON.stringify(b).match(/"heard":"[^"]+"/);
    assert(!heard, 'block ' + b.id + ' keeps what the child said: ' + (heard && heard[0]));
  }
});
t('every session has its draw and is self-administered', () => {
  for (const s of fx.sessions) {
    assert.strictEqual(s.item_bank_version, 'sa-battery');
    assert(drawOf.has(s.draw_id), 'session ' + s.id + ' has no draw');
    assert.strictEqual(drawOf.get(s.draw_id).sample_role, 'new');
  }
});
t('LP33/LP09: at least 5 coach-led and 5 auto sessions with tasks (a group under 5 shows <5)', () => {
  const n = (mode) => fx.sessions.filter((s) => withTask.has(s.id) && ((s.device || {}).block === 'rdf_manual') === (mode === 'manual')).length;
  assert(n('manual') >= 5, 'coach-led with tasks: ' + n('manual'));
  assert(n('auto') >= 5, 'auto with tasks: ' + n('auto'));
});
t('LP07: two coaches, sessions on more than one Pakistan day', () => {
  assert.deepStrictEqual([...new Set(fx.sessions.map((s) => s.coach))].sort(), ['a', 'b']);
  const days = new Set(fx.sessions.map((s) => new Date(new Date(s.started_at).getTime() + 5 * 3600e3).toISOString().slice(0, 10)));
  assert(days.size >= 3, 'days: ' + [...days]);
});
t('LP08: every skip and stop type, and a test ended before its first task', () => {
  const seen = new Set(fx.sessions.flatMap((s) => events(s).map((e) => e.type)));
  for (const k of STOPS) assert(seen.has(k), 'no ' + k + ' event');
  assert(fx.sessions.some((s) => !withTask.has(s.id) && events(s).some((e) => STOPS.includes(e.type))), 'no stop-only session');
});
t('LP10: words and passage tasks to label CWPM', () => {
  const blocks = new Set(fx.blocks.map((b) => b.block));
  for (const k of ['ur.words4', 'ur.story_w3', 'en.words4', 'en.story_w3']) assert(blocks.has(k), 'no ' + k);
});
t('LP11: children from the draw and children added on the spot', () => {
  const kinds = new Set(fx.sessions.map((s) => (drawOf.get(s.draw_id).algo_version === 'ctd-added-on-spot-v1' ? 'added' : 'drawn')));
  assert.deepStrictEqual([...kinds].sort(), ['added', 'drawn']);
});
t('LP30/LP31: a real Gilgit-Baltistan school', () => {
  assert.strictEqual(fx.gbSchool.region, 'Gilgit-Baltistan');
  assert(fx.gbSchool.id && fx.gbSchool.name && fx.gbSchool.emis);
});

console.log('niete_sa_dashboard_seed — re-pointing');
const places = [];
for (const school of ['s1', 's2', 's3']) for (let k = 0; k < 24; k++) places.push({ schoolId: school, classId: school + '-c' + (k % 3), studentId: school + '-k' + k });
const m = S.remap(fx, { coachA: 'coach-a', coachB: 'coach-b', places });
t('every session and draw sits on a demo school, class and child, never the same child twice', () => {
  assert.strictEqual(m.sessions.length, fx.sessions.length);
  assert.strictEqual(new Set(m.sessions.map((s) => s.student_id)).size, m.sessions.length);
  for (const s of m.sessions) {
    const d = m.draws.find((x) => x.id === s.draw_id);
    assert(d && d.student_id === s.student_id && d.school_id === s.school_id && d.class_id === s.class_id, 'session ' + s.id + ' and its draw disagree');
    assert(['coach-a', 'coach-b'].includes(s.coach_user_id));
    assert(new RegExp('^day:' + s.coach_user_id + ':' + s.school_id + ':\\d{4}-\\d{2}-\\d{2}$').test(s.visit_key), 'session ' + s.id + ' visit_key ' + s.visit_key);
  }
  assert.deepStrictEqual([...new Set(m.sessions.map((s) => s.school_id))].sort(), ['s1', 's2', 's3']);
});
t('draw ranks are unique per cycle and class (uq_child_test_draws_rank)', () => {
  const keys = m.draws.map((d) => d.cycle_id + '|' + d.class_id + '|' + d.draw_rank);
  assert.strictEqual(new Set(keys).size, keys.length);
});
t('too few demo children is an error, never a silent short seed', () => {
  assert.throws(() => S.remap(fx, { coachA: 'a', coachB: 'b', places: places.slice(0, 3) }), /too few enrolled children/);
});
t('insertSql names only the columns the rows carry and cannot be closed early', () => {
  const sql = S.insertSql('child_test_blocks', [{ id: 'x', note: 'a $fx$ b' }]);
  assert(/^insert into child_test_blocks \(id, note\) select id, note from jsonb_populate_recordset/.test(sql), sql);
  assert.strictEqual((sql.match(/\$fx\$/g) || []).length, 2);
});

console.log('niete_sa_dashboard_seed — the leader-portal driver uses it');
const flows = path.join(__dirname, '..', 'web', 'flows');
const driver = fs.readFileSync(path.join(flows, 'leader-assess.cjs'), 'utf8')
  + (fs.existsSync(path.join(flows, 'leader-assess-dash.cjs')) ? fs.readFileSync(path.join(flows, 'leader-assess-dash.cjs'), 'utf8') : '');
t('leader-assess.cjs seeds the dashboard sessions and the Gilgit-Baltistan school', () => {
  assert(/niete_sa_dashboard_seed/.test(driver), 'leader-assess.cjs does not require the seed');
  for (const id of ['LP33', 'LP07', 'LP08', 'LP10', 'LP11', 'LP09', 'LP30', 'LP31']) {
    const sc = require(path.join(flows, 'leader-assess.cjs')).find((x) => x.id === id);
    assert(sc && typeof sc.run === 'function', id + ' has no driver');
  }
  assert(!/the demo network has no Gilgit-Baltistan school/.test(driver), 'LP30/LP31 still report the demo network has no GB school');
  assert(!/the demo data holds no finished self-administered session/.test(driver), 'LP07-LP11/LP33 still report no sessions');
});

if (failed) { console.log(failed + ' failed'); process.exit(1); }
console.log('all passed');
