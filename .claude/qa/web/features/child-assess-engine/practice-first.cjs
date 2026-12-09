// practice-first — the story questions' practice example before the story (sa_r28_mcq_practice_first) on the web lane:
// CT330 (ON: every coach battery over HTTP, against the same form served OFF) and CT331 (OFF: false and no row, form by
// form). The switches are set on THIS run's own database (lib.cjs withSwitches). ON first, the OFF check after it: an OFF
// costs the server's hold. The scripted child through the page (taps before the story, nothing stored) is the unit test
// dashboard/tests/sa-r28-mcq-practice-first.service.test.js; this lane proves what the server hands a phone.
'use strict';
const crypto = require('crypto');
const { isDeepStrictEqual } = require('util');
const L = require('./lib.cjs');
const P = require('./_probe412.cjs');

const SW = 'sa_r28_mcq_practice_first';
const ROWS = { sa_r28_mcq: true, sa_rdf_w3_forms: true }; // the story questions in the RDF lists, as on sandbox
const FORMS = [1, 2, 3, 4, 5].flatMap((g) => ['ur', 'en'].map((l) => `sa.coach.G${g}.A.${l}`));
const LISTS = ['rdf_auto', 'rdf_manual'];
const KEY = /^sa\/v5\/(en|ur)\/([0-9a-f]{12})\.mp3$/;

const T = (b, id) => (b && Array.isArray(b.tasks) ? b.tasks.find((t) => t && t.id === id) || null : null);
const idx = (b, id) => (b.tasks || []).findIndex((t) => t && t.id === id);
// the story questions that carry a practice example and name their story (the ones the switch moves)
const withPractice = (b) => (b.tasks || []).filter((t) => t && t.kind === 'mcq' && Array.isArray(t.practice) && t.practice.length
  && t.depends_on && t.depends_on.task && T(b, t.depends_on.task));
const howtos = (b) => (b.tasks || []).filter((t) => t && t.howto === true);
const until = {
  on: (b) => howtos(b).length > 0,
  off: (b) => withPractice(b).length > 0 && howtos(b).length === 0,
};

async function every(ctx) { const out = {}; for (const f of FORMS) out[f] = await L.battery(ctx, f); return out; }

async function clipOk(ctx, key) {
  const r = await fetch(ctx.baseUrl + '/' + key, { cache: 'no-store' }).catch(() => null);
  if (!r || !r.ok) return 'GET /' + key + ' answered ' + (r ? r.status : 'nothing');
  const buf = Buffer.from(await r.arrayBuffer());
  const mp3 = buf.length > 800 && ((buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33) || (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0));
  return mp3 ? null : '/' + key + ' is not an mp3 (' + buf.length + ' bytes)';
}

// ON: `b` served with the switch on, `off` the same form served with it off. Returns the problems (pure but for clips).
async function checkOn(ctx, form, b, off) {
  const bad = [];
  const qs = withPractice(off);
  if (!qs.length) { if (!isDeepStrictEqual(b, off)) bad.push('no story questions with a practice item, yet the battery changed'); return { bad, moved: [] }; }
  const lang = b.lang === 'en' ? 'en' : 'ur';
  const back = JSON.parse(JSON.stringify(b)); // ON less the example, the practice put back: must be OFF exactly
  const moved = [];
  for (const q of qs) {
    const storyId = q.depends_on.task;
    const ex = howtos(b).find((t) => t.before === storyId);
    if (!ex) { bad.push('no practice example before ' + storyId); continue; }
    moved.push(ex.id);
    if (idx(b, ex.id) !== idx(b, storyId) - 1) bad.push(ex.id + ' is not right before ' + storyId + ' in tasks');
    if ((ex.items || []).length) bad.push(ex.id + ' has scored items');
    if (!isDeepStrictEqual(ex.practice, q.practice)) bad.push(ex.id + ' does not carry ' + q.id + '\'s own practice item unchanged');
    const qOn = T(b, q.id);
    if (!qOn || !Array.isArray(qOn.practice) || qOn.practice.length) bad.push(q.id + ' still opens with a practice item');
    if (idx(b, q.id) <= idx(b, storyId)) bad.push(q.id + ' does not come after ' + storyId);
    for (const k of LISTS) {
      const list = b[k], was = off[k];
      if (!Array.isArray(was) || !was.includes(storyId) || !was.includes(q.id)) continue;
      const i = list.indexOf(storyId), j = list.indexOf(q.id);
      if (list[i - 1] !== ex.id) bad.push(k + ': ' + ex.id + ' is not right before ' + storyId + ' (' + list.slice(Math.max(0, i - 2), i + 1).join(' ') + ')');
      // from the story to its questions: what OFF had there and nothing more, none of it bringing a story of its own
      const between = list.slice(i + 1, j), wasBetween = was.slice(was.indexOf(storyId) + 1, was.indexOf(q.id));
      const ownStory = [...between, q.id].filter((id) => { const t = T(b, id); return t && (t.howto === true || (Array.isArray(t.practice) && t.practice.some((p) => p && p.passage))); });
      if (j < i || !isDeepStrictEqual(between, wasBetween) || ownStory.length) bad.push(k + ': from ' + storyId + ' to ' + q.id + ': ' + between.join(' ') + (ownStory.length ? ' (brings its own story: ' + ownStory.join(' ') + ')' : ''));
    }
    // the lines: the battery's language, keyed by their words, never "test", each clip on the server
    for (const role of ['intro', 'after']) {
      const line = ex.script && ex.script[role];
      const m = line && typeof line.audio === 'string' ? line.audio.match(KEY) : null;
      if (!line || !line.text || !m) { bad.push(ex.id + ' has no ' + role + ' line with a sa/v5 clip'); continue; }
      if (m[1] !== lang) bad.push(ex.id + ' ' + role + ' clip is ' + m[1] + ' in a ' + lang + ' battery');
      if (crypto.createHash('sha1').update(lang + '|' + line.text).digest('hex').slice(0, 12) !== m[2]) bad.push(ex.id + ' ' + role + ' clip is not keyed by its words');
      if (lang === 'ur' ? !/[؀-ۿ]/.test(line.text) || /[A-Za-z]/.test(line.text) : /[^\x00-\x7F]/.test(line.text)) bad.push(ex.id + ' ' + role + ' line is not in ' + lang);
      if (/\btest\b|ٹیسٹ|امتحان/i.test(line.text)) bad.push(ex.id + ' ' + role + ' line calls it a test');
      const clip = await clipOk(ctx, line.audio);
      if (clip) bad.push(clip);
    }
    // put it back the OFF way
    back.tasks = back.tasks.filter((t) => t.id !== ex.id).map((t) => (t.id === q.id ? { ...t, practice: q.practice } : t));
    for (const k of LISTS) if (Array.isArray(back[k])) back[k] = back[k].filter((id) => id !== ex.id);
  }
  // key order of a task the route rebuilt can differ; compare as data
  if (!isDeepStrictEqual(JSON.parse(JSON.stringify(back)), JSON.parse(JSON.stringify(off)))) {
    const diff = (back.tasks || []).filter((t) => !isDeepStrictEqual(t, T(off, t.id))).map((t) => t.id);
    bad.push('beyond the example and the moved practice the battery changed: ' + (diff.join(' ') || 'its lists or its other keys'));
  }
  return { bad, moved };
}

// OFF: no example anywhere; the story questions keep their practice and come after their story in the RDF lists
function checkOff(form, b) {
  const bad = [];
  if (howtos(b).length) bad.push('a practice example is served: ' + howtos(b).map((t) => t.id).join(' '));
  for (const k of LISTS) if (Array.isArray(b[k]) && b[k].some((id) => /_howto/.test(id))) bad.push(k + ' names a practice example');
  for (const q of (b.tasks || []).filter((t) => t && t.kind === 'mcq' && t.depends_on && t.depends_on.task)) {
    if (!Array.isArray(q.practice) || !q.practice.length) bad.push(q.id + ' has no practice item');
    for (const k of LISTS) {
      const list = b[k];
      if (Array.isArray(list) && list.includes(q.id) && list.includes(q.depends_on.task) && list.indexOf(q.id) < list.indexOf(q.depends_on.task)) bad.push(k + ': ' + q.id + ' before its story');
    }
  }
  return bad;
}

const runs = {
  // CT330 (ON): every coach battery, against the same form served OFF
  async CT330(page, ctx) {
    const off = await P.withSwitches(ctx, { ...ROWS, [SW]: null }, until.off, () => every(ctx));
    return P.withSwitches(ctx, { ...ROWS, [SW]: true }, until.on, async () => {
      const on = await every(ctx);
      const out = {};
      for (const f of FORMS) {
        const { bad, moved } = await checkOn(ctx, f, on[f], off[f]);
        L.expect(!bad.length, f + ': ' + bad.join('; '));
        out[f] = moved;
        if (moved.length) {
          const b = on[f];
          out[f] = { moved, rdf_auto: (b.rdf_auto || []).filter((id) => /story/.test(id)) };
        }
      }
      const withExample = FORMS.filter((f) => Array.isArray(out[f] && out[f].moved) && out[f].moved.length);
      L.expect(withExample.some((f) => /\.ur$/.test(f)) && withExample.some((f) => /\.en$/.test(f)), 'no Urdu and English form carried a practice example: ' + JSON.stringify(out));
      return { forms: FORMS.length, with_example: withExample, G3_ur: out['sa.coach.G3.A.ur'], G3_en: out['sa.coach.G3.A.en'] };
    });
  },

  // CT331 (OFF): false, then no row; each form as today, and the two the same
  async CT331(page, ctx) {
    const asFalse = await P.withSwitches(ctx, { ...ROWS, [SW]: false }, until.off, () => every(ctx));
    const asAbsent = await P.withSwitches(ctx, { ...ROWS, [SW]: null }, until.off, () => every(ctx));
    const out = {};
    for (const f of FORMS) {
      const bad = checkOff(f, asFalse[f]);
      if (!isDeepStrictEqual(asFalse[f], asAbsent[f])) bad.push('false and no row serve different batteries');
      L.expect(!bad.length, f + ': ' + bad.join('; '));
      out[f] = withPractice(asFalse[f]).map((q) => q.id);
    }
    return { forms: FORMS.length, with_practice_on_the_questions: Object.keys(out).filter((f) => out[f].length), G3_ur: out['sa.coach.G3.A.ur'] };
  },
};
const order = { CT330: 40, CT331: 41 };

module.exports = { runs, order, checkOn, checkOff };
