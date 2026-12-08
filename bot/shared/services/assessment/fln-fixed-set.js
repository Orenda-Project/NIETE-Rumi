'use strict';
/**
 * FLN fixed sets (TASK-399, bd-zf49au): the pure side of serving a pre-built placement round as the donor of an
 * assessment request. A round pack is built only from reviewed sets (review.checked_by non-empty); anything short
 * of a full round is null, never a substitute. No model, no network; the only I/O is the injectable loader.
 */
const fs = require('fs');
const path = require('path');
const { clean } = require('./paper-reuse');

const FLN_SWITCH = 'assessment_fln_fixed_sets';
const DATA_DIR = path.join(__dirname, '..', '..', 'data', 'fln-placement');
const LANG = { urdu: 'ur', english: 'en' };
const FORMS = { 1: ['A', 'B'], 2: ['C', 'D'] };
const KEY_RE = /^fln\/(?:(?:ur|en)\/g(?:1-2|3|4-5)|ma\/g[1-5]\/(?:ur|en))$/;

const band = (g) => (g <= 2 ? 'g1-2' : g === 3 ? 'g3' : 'g4-5');
const copy = (v) => JSON.parse(JSON.stringify(v));
const reviewed = (s) => !!(s && s.review && typeof s.review.checked_by === 'string' && s.review.checked_by.trim());

function setKey({ grade, subject, digits, medium } = {}) {
  if (typeof grade !== 'number' || !Number.isInteger(grade) || grade < 1 || grade > 5) return null;
  if (subject === 'maths') {
    const ok = (v) => v === 'ur' || v === 'en';
    const d = digits ? (ok(digits) ? digits : null) : (ok(medium) ? medium : null);
    return d ? `fln/ma/g${grade}/${d}` : null;
  }
  return LANG[subject] ? `fln/${LANG[subject]}/${band(grade)}` : null;
}

function defaultRead(rel) { return JSON.parse(fs.readFileSync(path.join(DATA_DIR, rel), 'utf8')); }

function listSets(key, { read = defaultRead } = {}) {
  if (typeof key !== 'string' || !KEY_RE.test(key)) return [];
  const p = key.split('/');
  try {
    const sets = (read(p[1] === 'ma' ? `ma/${p[2]}.json` : `${p[1]}/${p[2]}.json`) || {}).sets;
    if (!Array.isArray(sets)) return [];
    return p[1] === 'ma' ? sets.filter((s) => s && s.digits === p[3]) : sets;
  } catch (_e) { return []; }
}

const urNum = (s) => String(s).replace(/\d/g, (d) => String.fromCharCode(0x06F0 + Number(d)));
const FIELD = { WORDS: 'n', N: 'n', PASS: 'pass', STOP: 'stop', EARLY: 'early_stop' };
const PH_RE = /\{(?:R(\d)_([A-Z]+)|Q_(N|PASS))\}/g;

function value(content, m, r, name, q) {
  const c = content.find((x) => x.rung === `R${q ? 1 : r}`);
  const v = c && (q ? c[`q_${q.toLowerCase()}`] : FIELD[name] && c[FIELD[name]]);
  if (v === undefined || v === null || v === false) throw new Error(`unfilled placeholder ${m}`);
  return v;
}

/**
 * {R1_WORDS}, {Q_N} etc. from each form's own content; an unknown or missing value throws, nothing prints
 * unfilled. `contents` is one content list per form; a value the forms disagree on prints per form: "51 (A) / 48 (B)".
 */
function fill(text, contents, ur, forms = []) {
  const num = (v) => (ur ? urNum(v) : String(v));
  return String(text || '').replace(PH_RE, (m, r, name, q) => {
    const vs = contents.map((content) => value(content, m, r, name, q));
    return vs.every((v) => v === vs[0]) ? num(vs[0]) : vs.map((v, i) => `${num(v)} (${forms[i]})`).join(' / ');
  }).replace(/\{[^}]*\}/g, (m) => { throw new Error(`unfilled placeholder ${m}`); });
}

function readingPack(sets, round, key) {
  const forms = FORMS[round].map((f) => sets.find((s) => s && s.form === f && s.round === round && reviewed(s)));
  if (forms.some((f) => !f || !f.examJson || !f.examJson._oral)) return null;
  const [fa, fb] = FORMS[round];
  const orals = forms.map((f) => copy(f.examJson._oral));
  const ur = orals[0].cardClass === 'fln-ur';
  const tasks = []; const content = []; // a shipped task without `scoring` is one rubric line, scored 'each'
  orals.forEach((o, i) => {
    const f = FORMS[round][i];
    o.tasks.forEach((t) => tasks.push({ scoring: 'each', ...t, id: `${f}-${t.id}`, label_en: `${t.label_en} (${f})`, label_ur: `${t.label_ur} (${f})` }));
    o.content.forEach((c) => content.push({ ...c, id: `${f}-${c.id}` }));
  });
  const raw = forms.map((f) => f.examJson._oral.content);
  const L = ur ? 'ur' : 'en';
  const one = (vals) => [...new Set(vals.filter((v) => typeof v === 'string' && v.trim()))].join(' / ');
  const note = (lang, rule) => [rule, ...new Set(orals.map((o, i) => fill(o[`note_${lang}`] ?? (lang === L ? o.note : ''), [raw[i]], lang === 'ur' && ur)))].filter(Boolean).join(' ');
  const title = (lang) => one(orals.map((o) => o[`title_${lang}`] ?? o.title));
  // The teacher script (ruling 9.1): one language per file, printed once; a number the forms disagree on is per form.
  const script = one(orals.map((o) => o.teacher_script)) ? fill(orals.find((o) => o.teacher_script).teacher_script, raw, ur, FORMS[round]) : '';
  const oral = {
    ...orals[0], tasks, content, marks: orals.reduce((a, o) => a + (o.marks || 0), 0),
    title_en: title('en'), title_ur: title('ur'),
    note_en: note('en', `Odd roll numbers read form ${fa}, even roll numbers read form ${fb}.`),
    note_ur: note('ur', `طاق رول نمبر فارم ${fa}، جفت رول نمبر فارم ${fb} پڑھیں۔`),
  };
  delete oral.title; delete oral.note; delete oral.teacher_script;
  if (script) oral.teacher_script = script;
  return { setKey: key, round, questionCount: forms.reduce((a, f) => a + (f.questionCount || 0), 0), examJson: { seen: {}, unseen: {}, _oral: oral } };
}

function mathsPack(sets, round, key) {
  const s = sets.find((x) => x && x.round === round && reviewed(x));
  return s ? { setKey: key, round, questionCount: s.questionCount, examJson: copy(s.examJson) } : null;
}

function buildRoundPack({ sets, round, setKey: key } = {}) {
  if (!Array.isArray(sets) || !sets.length || (round !== 1 && round !== 2)) return null;
  return sets.some((s) => s && s.subject === 'maths') ? mathsPack(sets, round, key) : readingPack(sets, round, key);
}

function toDonor(pack) {
  if (!pack) return null;
  return { id: `fln:${pack.setKey}:r${pack.round}`, examJson: clean(pack.examJson), questionCount: pack.questionCount, model: 'fixed-fln', pageReference: null };
}

module.exports = { FLN_SWITCH, setKey, listSets, buildRoundPack, toDonor };
