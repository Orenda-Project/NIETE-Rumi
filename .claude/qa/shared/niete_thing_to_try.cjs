'use strict';
/* niete_thing_to_try.cjs — the lane data the v10 "thing to try" scenarios need (coaching.feature COA97–COA101,
 * bd-kbo9h0.31.29), on the run's own database only (niete_lane_seed.laneClient refuses any other).
 *
 *   - the sandbox's real slide scripts for grade_2_english_ch1_seg2 and grade_5_english_ch1_seg1
 *     (.claude/qa/fixtures/whatsapp/niete/coaching/ttt-slide-scripts.json), each hung on the lesson's CURRENT asset
 *     (niete_lp_asset_sources, source_url QA_SOURCE) when the seed holds none: the seed keeps maths scripts only, and a
 *     recording is graded against a plan's moves (LP fidelity) only when that plan has a script;
 *   - the driver in a QA school, app_settings.ab_v10_enabled on, and that school drawn into a v10 group
 *     (niete_coaching_ab_assignment) — exactly what the draw writes (ab-v10-arms groupFor reads nothing else).
 * restore() undoes every row it wrote. Test: node .claude/qa/shared/test_niete_thing_to_try.js. */
const fs = require('fs');
const path = require('path');

const QA_SOURCE = 'qa-e2e-lane-seed';
const FIXTURE = path.resolve(__dirname, '..', 'fixtures', 'whatsapp', 'niete', 'coaching', 'ttt-slide-scripts.json');
const REPO = path.resolve(__dirname, '..', '..', '..');

function loadScripts() { return JSON.parse(fs.readFileSync(FIXTURE, 'utf8')).rows; }

async function seedLane(LS, { uid, group = 'C' }) {
  const undo = [];
  for (const r of loadScripts()) {
    const [a] = await LS.get(`niete_lp_assets?lesson_id=eq.${r.lesson_id}&asset_kind=eq.lesson&is_current=eq.true&select=id,version_stamp,content_hash`);
    if (!a) throw new Error('the lane seed has no current lesson asset for ' + r.lesson_id);
    const have = await LS.get(`niete_lp_asset_sources?asset_id=eq.${a.id}&select=asset_id`);
    if (!have.length) {
      await LS.insert('niete_lp_asset_sources', [{ asset_id: a.id, lesson_id: r.lesson_id, version_stamp: a.version_stamp, content_hash: a.content_hash,
        slide_script: r.slide_script, source_url: QA_SOURCE, verified: 'qa' }]);
      undo.push(() => LS.del(`niete_lp_asset_sources?asset_id=eq.${a.id}&source_url=eq.${QA_SOURCE}`));
    }
    // the grader's move list, keyed (lesson, version, hash) exactly as the download the recording links to
    const mv = await LS.get(`niete_lp_fidelity_moves?lesson_id=eq.${r.lesson_id}&version_stamp=eq.${a.version_stamp}&content_hash=eq.${a.content_hash}&select=id`);
    if (!mv.length && r.fidelity_moves) {
      const [row] = await LS.insert('niete_lp_fidelity_moves', [{ ...r.fidelity_moves, lesson_id: r.lesson_id, version_stamp: a.version_stamp, content_hash: a.content_hash, model: QA_SOURCE + ':' + (r.fidelity_moves.model || '') }]);
      undo.push(() => LS.del(`niete_lp_fidelity_moves?id=eq.${row.id}`));
    }
  }
  const [u] = await LS.get(`users?id=eq.${uid}&select=id,school_id`);
  const before = u ? u.school_id : null;
  const [school] = await LS.insert('schools', [{ name: 'E2E Thing To Try School', region: 'Islamabad', source_system: 'qa_e2e_ttt', is_active: true }]);
  await LS.patch(`users?id=eq.${uid}`, { school_id: school.id });
  undo.push(() => LS.del(`schools?id=eq.${school.id}`));
  undo.push(() => LS.patch(`users?id=eq.${uid}`, { school_id: before }));
  const [sw] = await LS.get('app_settings?key=eq.ab_v10_enabled&select=key,value');
  if (sw) { await LS.patch('app_settings?key=eq.ab_v10_enabled', { value: true }); undo.push(() => LS.patch('app_settings?key=eq.ab_v10_enabled', { value: sw.value })); }
  else { await LS.insert('app_settings', [{ key: 'ab_v10_enabled', value: true, description: 'qa e2e (bd-kbo9h0.31.29)' }]); undo.push(() => LS.del('app_settings?key=eq.ab_v10_enabled')); }
  const setGroup = async (g) => {
    await LS.del(`niete_coaching_ab_assignment?school_id=eq.${school.id}`);
    if (g) await LS.insert('niete_coaching_ab_assignment', [{ school_id: school.id, ab_group: g, block: 'qa', seed: 'qa-e2e-ttt' }]);
  };
  await setGroup(group);
  undo.push(() => LS.del(`niete_coaching_ab_assignment?school_id=eq.${school.id}`));
  return {
    schoolId: school.id, setGroup,
    restore: async () => { for (const f of undo.reverse()) { try { await f(); } catch (_) { /* best effort */ } } },
  };
}

/** The line thing-to-try.js appends to a plan caption (coaching-messages thingToTryCaption), for a thing that fits. */
function captionTail(caption, thing, lang = 'en') {
  const { getCoachingMessage } = require(path.join(REPO, 'bot', 'shared', 'config', 'coaching-messages.js'));
  return getCoachingMessage('thingToTryCaption', lang).replace('{{thing}}', () => thing);
}
/** Does the caption END with the thing-to-try line for `thing`? (A long thing is clipped with … in the caption.) */
function endsWithThing(caption, thing, lang = 'en') {
  const tail = captionTail(caption, '', lang);
  const last = String(caption || '').split('\n\n').pop();
  if (!last.startsWith(tail)) return false;
  const shown = last.slice(tail.length);
  return shown === thing || (shown.endsWith('…') && thing.startsWith(shown.slice(0, -1)));
}
/** Does the caption name the thing anywhere? */
function namesThing(caption, thing) { return !!thing && String(caption || '').includes(String(thing).slice(0, 40)); }

/** The structured events named `name` in a pino-pretty log (the lane's worker.log): a header line, then indented
 *  `key: value` fields (a value may span lines, as an array does). → [{ key: value }], values JSON-parsed. */
function logEvents(text, name) {
  const lines = String(text || '').replace(/\x1b\[[0-9;]*m/g, '').split('\n');
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    if (!/^\[\d{4}-/.test(lines[i]) || !lines[i].endsWith(': ' + name)) continue;
    const ev = {}; let key = null; let buf = '';
    const flush = () => { if (key === null) return; try { ev[key] = JSON.parse(buf); } catch (_) { ev[key] = buf.trim(); } key = null; buf = ''; };
    for (let j = i + 1; j < lines.length && !/^\[\d{4}-/.test(lines[j]); j++) {
      const m = /^    ([A-Za-z_][\w]*): (.*)$/.exec(lines[j]);
      if (m) { flush(); key = m[1]; buf = m[2]; } else if (key !== null) buf += '\n' + lines[j];
    }
    flush();
    out.push(ev);
  }
  return out;
}

module.exports = { QA_SOURCE, loadScripts, seedLane, captionTail, endsWithThing, namesThing, logEvents };
