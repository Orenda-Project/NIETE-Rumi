#!/usr/bin/env node
'use strict';
/* Red-first (bd-kbo9h0.31.29): niete_thing_to_try.cjs — the lane data COA97–COA101 need, on the run's own database.
 * A fake PostgREST client stands in for niete_lane_seed.laneClient. Red: the helper and its fixture did not exist. */
const path = require('path');
let fail = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fail++; };
let T;
try { T = require(path.join(__dirname, 'niete_thing_to_try.cjs')); } catch (e) { ok(false, 'niete_thing_to_try.cjs loads: ' + e.message); process.exit(1); }

// the fixture: real scripts for both lessons, lesson content only
const fx = T.loadScripts();
ok(fx.length === 2 && fx.every((r) => r.slide_script && r.slide_script.meta), 'the fixture holds two slide scripts with their meta');
ok(fx.some((r) => r.lesson_id === 'grade_2_english_ch1_seg2' && r.slide_script.meta.grade === 2 && r.slide_script.meta.subject === 'english'), 'Grade 2 English ch1 seg2 is in it');
ok(fx.some((r) => r.lesson_id === 'grade_5_english_ch1_seg1'), 'Grade 5 English ch1 seg1 is in it');
ok(fx.every((r) => r.fidelity_moves && Array.isArray(r.fidelity_moves.moves) && r.fidelity_moves.moves.length >= 5), 'each lesson carries its move list (the fidelity grader grades nothing without one: lp_absent)');
ok(!/\b92\d{9,}\b|@[a-z0-9.-]+\.[a-z]{2,}/i.test(JSON.stringify(fx)), 'no phone number or e-mail in the fixture');

function fakeLS() {
  const db = { niete_lp_assets: [{ id: 'A2', lesson_id: 'grade_2_english_ch1_seg2', asset_kind: 'lesson', is_current: true, version_stamp: 'v2', content_hash: 'h2' },
    { id: 'A5', lesson_id: 'grade_5_english_ch1_seg1', asset_kind: 'lesson', is_current: true, version_stamp: 'v5', content_hash: 'h5' }],
    niete_lp_asset_sources: [], niete_lp_fidelity_moves: [], schools: [], users: [{ id: 'U', school_id: null }], app_settings: [], niete_coaching_ab_assignment: [] };
  const log = [];
  const table = (p) => String(p).split('?')[0];
  const q = (p) => Object.fromEntries(String(p).split('?')[1] ? String(p).split('?')[1].split('&').map((kv) => kv.split('=')).filter((x) => x[1] && /^eq\./.test(x[1])).map(([k, v]) => [k, v.slice(3)]) : []);
  const match = (row, f) => Object.entries(f).every(([k, v]) => String(row[k]) === v);
  return { db, log,
    get: async (p) => db[table(p)].filter((r) => match(r, q(p))),
    insert: async (t, rows) => { log.push(['insert', t, rows]); const out = rows.map((r, i) => ({ id: r.id || (t + (db[t].length + i + 1)), ...r })); db[t].push(...out); return out; },
    patch: async (p, body) => { log.push(['patch', table(p), q(p), body]); const rs = db[table(p)].filter((r) => match(r, q(p))); rs.forEach((r) => Object.assign(r, body)); return rs; },
    del: async (p) => { log.push(['del', table(p), q(p)]); const f = q(p); const keep = db[table(p)].filter((r) => !match(r, f)); const gone = db[table(p)].length - keep.length; db[table(p)] = keep; return Array(gone).fill({}); },
  };
}

(async () => {
  const LS = fakeLS();
  const lane = await T.seedLane(LS, { uid: 'U', group: 'C' });
  const src = LS.db.niete_lp_asset_sources;
  ok(src.length === 2 && src.every((s) => s.source_url === T.QA_SOURCE), 'a script is hung on each lesson\'s current asset, marked ' + T.QA_SOURCE);
  ok(src.some((s) => s.asset_id === 'A2' && s.version_stamp === 'v2' && s.content_hash === 'h2'), 'on the CURRENT asset\'s own version and hash');
  const mvs = LS.db.niete_lp_fidelity_moves;
  ok(mvs.length === 2 && mvs.some((m) => m.lesson_id === 'grade_2_english_ch1_seg2' && m.version_stamp === 'v2' && m.content_hash === 'h2' && m.moves.length >= 5), 'a move list is hung on each lesson\'s current version and hash');
  ok(LS.db.users[0].school_id && LS.db.schools.length === 1, 'the driver is put in a QA school');
  ok(LS.db.app_settings.some((r) => r.key === 'ab_v10_enabled' && r.value === true), 'ab_v10_enabled is on');
  ok(LS.db.niete_coaching_ab_assignment.some((r) => r.school_id === LS.db.users[0].school_id && r.ab_group === 'C'), 'her school is drawn into group C');
  await lane.setGroup('A');
  ok(LS.db.niete_coaching_ab_assignment.length === 1 && LS.db.niete_coaching_ab_assignment[0].ab_group === 'A', 'setGroup moves the school to group A');
  await lane.setGroup(null);
  ok(LS.db.niete_coaching_ab_assignment.length === 0, 'setGroup(null) takes the school out of the draw');
  await lane.restore();
  ok(src.length === 2 && LS.db.niete_lp_asset_sources.length === 0 && LS.db.niete_lp_fidelity_moves.length === 0, 'restore deletes the scripts and move lists it hung');
  ok(LS.db.users[0].school_id === null && LS.db.schools.length === 0 && LS.db.app_settings.length === 0, 'restore puts the driver, the school and the switch back');

  // an asset that already has a script is left alone
  const LS2 = fakeLS(); LS2.db.niete_lp_asset_sources.push({ asset_id: 'A2', lesson_id: 'grade_2_english_ch1_seg2', source_url: 'seed' });
  await T.seedLane(LS2, { uid: 'U', group: 'D' });
  ok(LS2.db.niete_lp_asset_sources.filter((s) => s.asset_id === 'A2').length === 1, 'an asset the seed already scripted is not given a second script');

  // the caption check
  const line = T.captionTail('Your lesson plan: Use phonics', 'Next class, have partners say their name and ask a question.', 'en');
  ok(T.endsWithThing('Your lesson plan: Use phonics\n\n' + line, 'Next class, have partners say their name and ask a question.', 'en'), 'endsWithThing reads the thing-to-try line at the end of a caption');
  ok(!T.endsWithThing('Your lesson plan: Use phonics', 'Next class, have partners say their name and ask a question.', 'en'), 'and not on a caption without it');
  // the worker's pretty log: one event is a header line and its indented fields, ANSI-coloured
  const LOG = '[2026-12-09 11:12:11.6 +0500] \u001b[32mINFO\u001b[39m: \u001b[36mcoaching.thing_to_try.checked\u001b[39m\n'
    + '    \u001b[35mevent\u001b[39m: "coaching.thing_to_try.checked"\n    sessionId: "S2"\n    outcome: "partly"\n    judgedMoveId: "m1"\n    moveIds: [\n      "m1"\n    ]\n'
    + '    evidence: "[00:00] Teacher: \u201clet us remember\u201d"\n    why: "no partner sentence."\n    carried: true\n'
    + '[2026-12-09 11:12:11.7 +0500] INFO: other\n    sessionId: "S2"\n';
  const evs = typeof T.logEvents === 'function' ? T.logEvents(LOG, 'coaching.thing_to_try.checked') : [];
  ok(evs.length === 1 && evs[0].sessionId === 'S2' && evs[0].outcome === 'partly' && evs[0].judgedMoveId === 'm1' && evs[0].carried === true
    && /let us remember/.test(evs[0].evidence) && Array.isArray(evs[0].moveIds) && evs[0].moveIds[0] === 'm1', 'logEvents reads one pretty-printed event with its fields: ' + JSON.stringify(evs[0] || null));
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('FAIL threw: ' + e.stack); process.exit(1); });
