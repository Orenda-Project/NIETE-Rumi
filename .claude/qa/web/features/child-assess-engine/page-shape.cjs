// page-shape — the battery a phone receives under the content switches (bd-q8wt5e.41.2): the served
// /sa/batteries/<form>.json read over HTTP from the stack, every coach form, against the built battery file in the repo.
// CT140 CT141 CT142 CT174 CT204 CT205 CT206. ON groups run first (order 10..), OFF groups last (order 90..): turning a
// switch OFF costs the server's 60 s hold (lib.cjs withSwitches).
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const L = require('./lib.cjs');
const P = require('./_probe412.cjs');

const ROOT = path.join(__dirname, '..', '..', '..', '..', '..');
const BUILT = path.join(ROOT, 'bot', 'shared', 'data', 'child-test', 'sa');
const GOLDEN = path.join(ROOT, 'dashboard', 'tests', '__golden__', 'sa-r28-off-identity.json');
const FORMS = [1, 2, 3, 4, 5].flatMap((g) => ['ur', 'en'].map((l) => `sa.coach.G${g}.A.${l}`));
const built = (form) => JSON.parse(fs.readFileSync(path.join(BUILT, form + '.json'), 'utf8'));
const sha = (o) => crypto.createHash('sha256').update(JSON.stringify(o)).digest('hex');
const T = (b, id) => b.tasks.find((t) => t.id === id) || null;
const ui = (b) => b.ui || {};
const noAccept = (x) => { if (!x || !('accept' in x)) return x; const { accept: _a, ...rest } = x; return rest; };

async function every(ctx, fn) { const out = {}; for (const f of FORMS) out[f] = await fn(f, await L.battery(ctx, f)); return out; }

// every switch the battery route reads (sa-battery-switches.js SWITCHES, the voice sets), OFF
function allOffRows() {
  const { SWITCHES } = require(path.join(ROOT, 'dashboard', 'routes', 'sa-battery-switches.js'));
  const rows = {};
  for (const k of new Set(Object.values(SWITCHES))) rows[k] = false;
  for (const k of ['sa_voice_v2', 'sa_voice_v4', 'sa_voice_tashdeed']) rows[k] = false;
  return rows;
}

const W3 = { sa_rdf_w3_forms: true };

const runs = {
  // CT205: letter_pick (and mcq) take the place of the read-aloud letter sounds (the spoken story questions) in both lists
  async CT205(page, ctx) {
    const kinds = [['letter_pick', 'sa_r28_letter_pick', 'letter_sounds5', 'letter_pick10'], ['mcq', 'sa_r28_mcq', 'story_comp_w3', 'story_mcq_w3']];
    const ev = {};
    // letter_pick alone, then letter_pick and mcq together (the server holds an ON 60 s: never mcq alone after it)
    const swaps = [];
    for (const [kind, row, oldId, newId] of kinds) {
      swaps.push([oldId, newId, row]);
      const rows = Object.fromEntries(swaps.map(([, , r]) => [r, true]));
      const swap = (id) => { for (const [o, n] of swaps) for (const l of ['ur', 'en']) if (id === l + '.' + o) return l + '.' + n; return id; };
      ev[kind] = await P.withSwitches(ctx, { ...W3, ...rows }, (b) => ui(b)['r28_' + kind] === true && b.tasks.some((t) => t.id === 'ur.' + newId), async () => every(ctx, async (form, b) => {
        const raw = built(form);
        for (const lang of ['ur', 'en']) {
          const was = lang + '.' + oldId, now = lang + '.' + newId;
          const rawNew = T(raw, now);
          L.expect(rawNew && rawNew.replaces === was, form + ': the built file has no ' + now + ' replacing ' + was);
          for (const list of ['rdf_auto', 'rdf_manual']) {
            const want = raw[list].map(swap);
            L.expect(JSON.stringify(b[list]) === JSON.stringify(want), form + ' ' + list + ' with ' + Object.keys(rows).join('+') + ' on: ' + JSON.stringify(b[list]) + ' — wanted ' + JSON.stringify(want));
          }
          L.expect(!T(b, was), form + ': ' + was + ' is still in the battery with ' + row + ' on');
          const t = T(b, now);
          L.expect(t && t.kind === (kind === 'mcq' ? 'mcq' : 'pick'), form + ': no served ' + now + ' of kind ' + kind);
          // the task's place: where the old one sat among the tasks
          L.expect(b.tasks.findIndex((x) => x.id === now) === raw.tasks.filter((x) => !x.r28).findIndex((x) => x.id === was), form + ': ' + now + ' is not at ' + was + '\'s place in tasks');
          // the round's own lines: the task's script (intro / instruction, voiced); no lines_r28 / r28_tasks key reaches a phone
          const lines = Object.entries(t.script || {});
          L.expect(lines.length >= 4 && lines.every(([, l]) => l && l.text && l.audio), form + ' ' + now + ': its script lines are not all voiced: ' + lines.map(([k, l]) => k + (l && l.audio ? '' : '(no audio)')).join(' '));
          L.expect(JSON.stringify(t.script) === JSON.stringify(rawNew.script), form + ' ' + now + ': the served script differs from the built file\'s');
          L.expect(!('lines_r28' in b) && !('r28_tasks' in b), form + ': lines_r28 / r28_tasks reached the phone');
          if (kind === 'mcq') L.expect(JSON.stringify(t.depends_on) === JSON.stringify(T(raw, was).depends_on), form + ': ' + now + ' lost the gate of ' + was + ' (' + JSON.stringify(t.depends_on) + ')');
        }
        return { rdf_auto: b.rdf_auto.filter((id) => /letter_pick|mcq/.test(id)), flag: ui(b)['r28_' + kind] };
      }));
    }
    return { forms: FORMS.length, letter_pick: ev.letter_pick['sa.coach.G3.A.ur'], mcq: ev.mcq['sa.coach.G3.A.ur'], note: 'the built files\' lines_r28 is {}: the round-28 lines live in each r28 task\'s own script (asserted voiced and served as built)' };
  },

  // CT206 (ON, then OFF): the ceiling's extension items after today's, the grid in order, base_n; OFF sliced away
  async CT206(page, ctx) {
    const base = (b) => { const t = T(b, 'ur.words4'); return t && t.base_n === 4; }; // no sa_r8_counts spare in the base
    const on = await P.withSwitches(ctx, { ...W3, sa_r8_counts: false, sa_r28_ceiling: true }, (b) => ui(b).r28_ceiling === true && !ui(b).r8_counts && base(b), async () => every(ctx, async (form, b) => {
      const raw = built(form);
      const ext = raw.tasks.filter((t) => Array.isArray(t.ext_items) && t.ext_items.length);
      L.expect(ext.length >= 4, form + ': the built file has only ' + ext.length + ' task(s) with extension items');
      const seen = [];
      for (const r of ext) {
        const t = T(b, r.id);
        if (!t) continue; // a task the served battery does not run (none expected)
        L.expect(r.time_limit_s, form + ' ' + r.id + ' has ext items but no clock');
        // the EN familiar words' accepted forms are the scorer's, never served (sa-battery-switches.js r28_accept)
        const want = r.items.concat(r.ext_items).map(noAccept);
        L.expect(JSON.stringify(t.items) === JSON.stringify(want), form + ' ' + r.id + ': items are not today\'s ' + r.items.length + ' then the ' + r.ext_items.length + ' extension items in order');
        L.expect(t.base_n === r.base_n && r.base_n === r.items.length, form + ' ' + r.id + ': base_n ' + t.base_n + ', today\'s items ' + r.items.length);
        if (Array.isArray(r.grid)) L.expect(JSON.stringify(t.grid) === JSON.stringify(want.map((it) => (it.show != null ? it.show : it.target))), form + ' ' + r.id + ': the grid does not list every item in order');
        L.expect(t.items.slice(r.items.length).every((it) => it.ext === true), form + ' ' + r.id + ': an extension item is not marked ext');
        L.expect(!('ext_items' in t) && !('ext_stop' in t), form + ' ' + r.id + ': ext_items / ext_stop reached the phone');
        seen.push(r.id + ' ' + r.items.length + '+' + r.ext_items.length);
      }
      L.expect(seen.length === ext.length, form + ': served ' + seen.length + ' of ' + ext.length + ' extended tasks');
      return seen;
    }));
    const off = await P.withSwitches(ctx, { ...W3, sa_r8_counts: false, sa_r28_ceiling: false }, (b) => !ui(b).r8_counts && ui(b).r28_ceiling !== true && !b.tasks.some((t) => 'base_n' in t), async () => every(ctx, async (form, b) => {
      const raw = built(form);
      for (const r of raw.tasks.filter((t) => Array.isArray(t.ext_items))) {
        const t = T(b, r.id);
        if (!t) continue;
        L.expect(JSON.stringify(t.items) === JSON.stringify(r.items.map(noAccept)) && !('base_n' in t) && !('ext_items' in t) && !('ext_stop' in t), form + ' ' + r.id + ' with sa_r28_ceiling off is not exactly today\'s');
        if (Array.isArray(r.grid)) L.expect(JSON.stringify(t.grid) === JSON.stringify(r.grid), form + ' ' + r.id + ': the grid differs from today\'s with the switch off');
      }
      return 'today';
    }));
    return { on: on['sa.coach.G3.A.ur'], forms: FORMS.length, off: off['sa.coach.G3.A.ur'] };
  },

  // CT140: sa_r8_counts on (the RDF forms are the W3 lists): the content owner's counts
  async CT140(page, ctx) {
    const WANT = {
      'ur.letter_sounds5': [1, 5], 'ur.words4': [2, 5], 'en.letter_names5': [1, 5], 'en.letter_sounds5': [1, 5], 'en.words4': [2, 5],
      'ma.discrimination2': [null, 3], 'ma.add2i': [null, 5], 'ma.sub2i': [null, 5], 'ma.mul2i': [null, 4],
    };
    const SAME = ['ma.number_id8', 'ma.missing4', 'ma.fluency1m'];
    // the letter sounds read aloud (not the round-28 picker), today's grid (no ceiling): the parts the counts name
    const R28OFF = { sa_r28_letter_pick: false, sa_r28_mcq: false, sa_r28_ceiling: false };
    const plain = (b) => !b.tasks.some((t) => t.r28 || 'base_n' in t);
    const today = await P.withSwitches(ctx, { ...W3, ...R28OFF, sa_r8_counts: false }, (b) => !ui(b).r8_counts && Array.isArray(b.rdf_auto) && plain(b), async () => {
      const out = {}; for (const f of FORMS) out[f] = await L.battery(ctx, f); return out;
    });
    const got = await P.withSwitches(ctx, { ...W3, ...R28OFF, sa_r8_counts: true }, (b) => ui(b).r8_counts === true && plain(b), async () => every(ctx, async (form, b) => {
      const row = {};
      for (const [id, [p, s]] of Object.entries(WANT)) {
        const t = T(b, id);
        L.expect(t, form + ': no ' + id);
        L.expect(b.rdf_auto.includes(id), form + ': ' + id + ' is not in RDF auto');
        if (p != null) L.expect(t.practice.length === p, form + ' ' + id + ': ' + t.practice.length + ' practice, wanted ' + p);
        L.expect(t.items.length === s, form + ' ' + id + ': ' + t.items.length + ' scored, wanted ' + s);
        row[id] = [t.practice.length, t.items.length];
      }
      for (const id of SAME) {
        const a = T(b, id), was = T(today[form], id);
        L.expect(JSON.stringify(a.items) === JSON.stringify(was.items) && JSON.stringify(a.practice) === JSON.stringify(was.practice), form + ' ' + id + ' changed with sa_r8_counts on');
        row[id] = 'as today ' + [a.practice.length, a.items.length];
      }
      return row;
    }));
    return { 'sa.coach.G3.A.ur': got['sa.coach.G3.A.ur'], forms: FORMS.length, note: 'the RDF auto list runs these tasks (asserted in rdf_auto); the counts are the served tasks the page runs' };
  },

  // CT142 (OFF): every RDF subsection as today; a story question waits 10 s
  async CT142(page, ctx) {
    const got = await P.withSwitches(ctx, { ...W3, sa_r8_counts: false, sa_r28_ceiling: false, sa_r28_letter_pick: false, sa_r28_mcq: false },
      (b) => !ui(b).r8_counts && Array.isArray(b.rdf_auto) && !b.tasks.some((t) => 'base_n' in t || t.r28), async () => every(ctx, async (form, b) => {
        const raw = built(form);
        const row = {};
        for (const id of b.rdf_auto) {
          const t = T(b, id), r = T(raw, id);
          L.expect(t && r, form + ': ' + id + ' missing');
          L.expect((t.practice || []).length === (r.practice || []).length && (t.items || []).length === (r.items || []).length, form + ' ' + id + ': ' + (t.practice || []).length + '/' + (t.items || []).length + ' vs today ' + (r.practice || []).length + '/' + (r.items || []).length);
          row[id] = [(t.practice || []).length, (t.items || []).length];
        }
        for (const id of ['ur.story_comp_w3', 'en.story_comp_w3']) L.expect(T(b, id).question_timeout_s === 10, form + ' ' + id + ' waits ' + T(b, id).question_timeout_s + ' s');
        return row;
      }));
    return { 'sa.coach.G3.A.ur': got['sa.coach.G3.A.ur'], forms: FORMS.length, story_question_s: 10 };
  },

  // CT174 (OFF): no r10_bigger_audio / r10_practice_gap on any coach form
  async CT174(page, ctx) {
    const got = await P.withSwitches(ctx, { sa_r10_bigger_audio: false, sa_r10_practice_gap: false }, (b) => !ui(b).r10_bigger_audio && !ui(b).r10_practice_gap, async () => every(ctx, async (form, b) => {
      L.expect(!('r10_bigger_audio' in ui(b)) && !('r10_practice_gap' in ui(b)), form + ' carries ' + JSON.stringify(ui(b)));
      return Object.keys(ui(b)).length;
    }));
    return { forms: Object.keys(got).length, ui_keys_on_G3_ur: got['sa.coach.G3.A.ur'] };
  },

  // CT204 (OFF): every switch the route reads OFF — each coach form served byte for byte as the pre-round-28 golden
  async CT204(page, ctx) {
    const golden = JSON.parse(fs.readFileSync(GOLDEN, 'utf8'));
    for (const f of FORMS) {
      const raw = built(f);
      L.expect(raw.r28_tasks && raw.r28_tasks.length && raw.tasks.some((t) => t.r28 === 'letter_pick') && raw.tasks.some((t) => t.r28 === 'mcq') && raw.tasks.some((t) => Array.isArray(t.ext_items) && t.ext_items.length), f + ': the built file does not carry the round-28 tasks and extension items (the Given)');
    }
    const g3 = golden.batteries['sa.coach.G3.A.ur.json'].all_off;
    const got = await P.withSwitches(ctx, allOffRows(), (b) => sha(b) === g3, async () => every(ctx, async (form, b) => {
      const want = golden.batteries[form + '.json'].all_off;
      L.expect(sha(b) === want, form + ' served ' + sha(b).slice(0, 12) + ', the pre-round-28 golden is ' + want.slice(0, 12));
      const leak = b.tasks.filter((t) => t.r28 || 'base_n' in t || 'ext_items' in t || 'ext_stop' in t || 'practice_r28' in t || 'r28_accept' in t).map((t) => t.id);
      L.expect(!leak.length && !('lines_r28' in b) && !('r28_tasks' in b) && !Object.keys(ui(b)).some((k) => /^r28/.test(k)), form + ': round 28 leaked: ' + leak.join(' '));
      return sha(b).slice(0, 12);
    }), { ms: 200000 });
    return { blocked: 'checked: with every switch the battery route reads OFF (' + Object.keys(allOffRows()).length + ' rows), all ' + FORMS.length
      + ' coach forms were served byte for byte as the pre-round-28 golden (dashboard/tests/__golden__/sa-r28-off-identity.json all_off sha256: '
      + JSON.stringify(got) + '), with no r28 task, extension item, round-28 line or flag. Not driven: "a scripted child through the Urdu and the English RDF auto forms produces today\'s events and results" '
      + 'because that golden run is recorded on the "earlier_on" switch state (every earlier switch ON at once, including all four sa_r13_oral_rule readers and both sa_r13_whole_stop readers), '
      + 'which one app_settings row per switch cannot make; the scripted run stays covered by dashboard/tests/sa-r28-off-identity.service.test.js' };
  },
};

const order = { CT140: 9, CT205: 10, CT206: 11, CT142: 90, CT174: 91, CT204: 92 };

module.exports = { runs, order };
