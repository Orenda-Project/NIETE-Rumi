'use strict';
/**
 * Pure validator for the FLN placement data: placement forms, practice pieces, word
 * lists and the numeracy mock. Strings in, problem strings out ('<where> <code>[:<detail>]'); an empty list
 * means the file is clean. The Urdu text rules live in fln-set-check.urdu.js. No I/O: the caller loads the
 * files and, when it can, the exposure blocklist.
 */
const U = require('./fln-set-check.urdu');
const R = require('./fln-set-check.rules');

const BANDS = { 'G1-2': 'lg', G3: 'md', 'G4-5': 'md' };
const GROUPS = { R1: 'Green', R2: 'Blue', R3: 'Yellow', R4: 'Orange' };
const RUNGS = Object.keys(GROUPS);
const KIND_CLASS = { ur: 'fln-ur', en: 'fln-en' };
const WORDLIST_SIZE = { ur: [44, 36], en: [40, 40] };
const MATHS_BANDS = [[0, 4], [5, 6], [7, 8], [9, 10]];
const RUNG_NAME = /\bR[1-4]\b|\brungs?\b|\bladder\b/i;
const URDU_LETTER = /[ء-يٮ-ۓ]/;
// One script per round: no Latin in an Urdu round, no Urdu in an English one (bd-zf49au.9).
const FOREIGN_SCRIPT = { ur: /[A-Za-z]/ };
const mixedScript = (f, lang) => isStr(f) && (FOREIGN_SCRIPT[lang] || URDU_LETTER).test(f);

const isStr = (s) => typeof s === 'string' && s.trim().length > 0;
const words = (s) => String(s).split(/\s+/).filter(Boolean);
const gramsOf = (s, n = 4) => { const t = U.tokens(U.normalise(s)); return Array.from({ length: Math.max(0, t.length - n + 1) }, (_, i) => t.slice(i, i + n).join(' ')); };

/** The text a child or teacher sees in one oral set: the fields where the rung name must never appear. */
function childFields(oral) {
  const out = [oral.title_en, oral.title_ur, oral.note_en, oral.note_ur];
  for (const t of oral.tasks || []) out.push(t.label_en, t.label_ur, t.instruction_en, t.instruction_ur);
  for (const c of oral.content || []) { out.push(c.script); for (const i of c.items || []) out.push(i.ask); }
  return out.filter(isStr);
}

/** Urdu rules for one piece of text, by rung (R1/R2 sentences may use the function words; R4 is letters). */
function textProblems(text, rung, lang) {
  if (lang !== 'ur') return [];
  return U.urduProblems(text, { homographs: rung !== 'R4', izafat: true, functionWords: rung === 'R1' || rung === 'R2' });
}

function reviewProblems(review, where) {
  if (!review || typeof review !== 'object') return [`${where} review-missing`];
  const out = [];
  if (typeof review.checked_by !== 'string') out.push(`${where} review-checked_by-not-string`);
  if (typeof review.date !== 'string') out.push(`${where} review-date-not-string`);
  if (review.open !== undefined && !Array.isArray(review.open)) out.push(`${where} review-open-not-array`);
  return out;
}

function taskProblems(c, t, where, lang) {
  const out = [];
  const p = (code) => out.push(`${where} ${code}`);
  const { n, pass, items = [] } = c;
  if (!Number.isInteger(n) || n < 1) return [`${where} n-invalid`];
  if (pass !== Math.ceil(0.8 * n)) p(`pass-not-ceil-0.8n:${pass}/${n}`);
  if (c.rung === 'R4') {
    if (c.early_stop !== 5) p('r4-early_stop-not-5');
    if ('stop' in c) p('r4-has-stop');
  } else {
    if (c.stop !== n - pass + 1) p(`stop-not-n-minus-pass-plus-1:${c.stop}`);
    if ('early_stop' in c) p('early_stop-only-on-r4');
  }
  if (!items.length) p('no-items');
  items.forEach((it, i) => {
    const w = `${where} item ${i + 1}`;
    if (!isStr(it.ask)) out.push(`${w} ask-missing`);
    if (!isStr(it.answer)) out.push(`${w} answer-missing`);
    else if (lang === 'ur' && (!URDU_LETTER.test(it.answer) || /[A-Za-z]/.test(it.answer))) out.push(`${w} answer-not-urdu-script`);
    if (c.rung === 'R1' && (!Array.isArray(it.accept) || !it.accept.length || !Array.isArray(it.reject))) out.push(`${w} r1-accept-reject-missing`);
    if (c.rung === 'R2' && it.tol !== (words(it.ask).length <= 7 ? 1 : 2)) out.push(`${w} tol-wrong:${it.tol}`);
    if (it.kind === 'aspirate' && lang === 'ur' && !U.isAspirate(it.ask)) out.push(`${w} aspirate-not-letter-plus-do-chashmi:${it.ask}`);
    for (const f of [it.ask, it.answer, ...(it.accept || [])]) if (isStr(f)) out.push(...textProblems(f, c.rung, lang).map((x) => `${w} ${x}`));
    if ([it.ask, ...[it.answer].filter(() => lang !== 'ur'), ...(it.accept || [])].some((f) => mixedScript(f, lang))) out.push(`${w} round-mixed-script`);
  });
  if (c.rung === 'R1') {
    if (c.q_n !== items.length) p('q_n-not-items');
    if (!(c.q_pass <= c.q_n && c.q_pass >= Math.ceil(0.75 * c.q_n))) p('q_pass-not-3of4-or-4of5');
    const first = words(String(c.script || '').split('\n')[0]).length;
    if (c.first_n !== first || first < 5 || first > 9) p(`first_n-wrong:${c.first_n}/${first}`);
    if (n !== words(c.script || '').length) p(`n-not-script-words:${n}`);
  } else if (n !== items.length) p(`n-not-items:${n}/${items.length}`);
  if (isStr(c.script)) out.push(...textProblems(c.script, c.rung, lang).map((x) => `${where} script ${x}`));
  if (mixedScript(c.script, lang)) out.push(`${where} script round-mixed-script`);
  return out;
}

function literacySetProblems(set, { lang, band }) {
  const where = `set ${set.id || '?'}`;
  const out = [];
  const p = (code) => out.push(`${where} ${code}`);
  if (!isStr(set.id)) out.push('set id-missing');
  if (![1, 2].includes(set.round)) p('round-invalid');
  else if (!(set.round === 1 ? ['A', 'B'] : ['C', 'D']).includes(set.form)) p('form-not-in-round');
  if (!isStr(set.slo) && !(Array.isArray(set.slo) && set.slo.length)) p('slo-missing');
  const e = set.examJson || {};
  const oral = e._oral;
  if (!oral) return [...out, `${where} oral-missing`];
  if (JSON.stringify(e.seen) !== '{}' || JSON.stringify(e.unseen) !== '{}') p('seen-unseen-not-empty');
  if (set.questionCount !== 4) p('questionCount-not-4');
  if (oral.cardClass !== KIND_CLASS[lang]) p('cardClass-wrong');
  if (oral.cardSize !== BANDS[band]) p('cardSize-wrong');
  if (lang === 'ur' && isStr(oral.teacher_script) && /[A-Za-z]/.test(oral.teacher_script.replace(/\{[A-Z0-9_]+\}/g, ''))) p('teacher-script-latin');
  const tasks = oral.tasks || [];
  if (tasks.map((t) => t.id).join() !== 't1,t2,t3,t4') p('task-ids-not-t1-t4');
  tasks.forEach((t) => { if (t.kind !== 'read_aloud') p(`${t.id} kind-not-read_aloud`); });
  if (oral.marks !== undefined && tasks.reduce((s, t) => s + (t.marks || 0), 0) !== oral.marks) p('marks-total-mismatch');
  const content = oral.content || [];
  tasks.forEach((t, i) => {
    const c = content.find((x) => x.id === t.id);
    if (!c) return p(`${t.id} content-missing`);
    if (c.rung !== RUNGS[i]) p(`${t.id} rung-order-wrong:${c.rung}`);
    out.push(...taskProblems(c, t, `${where} ${t.id}`, lang));
  });
  for (const f of childFields(oral)) if (RUNG_NAME.test(f)) p(`rung-name-in-child-text:${f.slice(0, 20)}`);
  const r4 = lang === 'ur' && content.find((c) => c.rung === 'R4');
  const row = r4 ? (r4.items || []).map((i) => i.ask) : [];
  if (r4) out.push(...[...R.r4PairProblems(row), ...R.r4GridProblems(row)].map((x) => `${where} ${r4.id} ${x}`));
  if (lang === 'ur') R.r3ReuseProblems(content).forEach(p);
  return [...out, ...reviewProblems(set.review, where)];
}

function mathsSetProblems(set, { grade }) {
  const where = `set ${set.id || '?'}`;
  const out = [];
  const p = (code) => out.push(`${where} ${code}`);
  if (!['ur', 'en'].includes(set.digits)) p('digits-invalid');
  if (set.round !== 1) p('round-not-1');
  if (set.grade !== grade) p('grade-mismatch');
  const e = set.examJson || {};
  if (e._oral) p('maths-has-oral');
  if (JSON.stringify(e._bands) !== JSON.stringify(MATHS_BANDS)) p('bands-wrong');
  const items = Object.values(e.unseen || {}).flatMap((t) => Object.values(t).flat());
  if (items.length !== 10 || set.questionCount !== 10) p(`item-count-not-10:${items.length}`);
  if (items.reduce((s, i) => s + i.marks, 0) !== set.questionCount) p('marks-not-question-count');
  items.forEach((it, i) => {
    const w = `${where} item ${i + 1}`;
    if (it.item_no !== i + 1) out.push(`${w} item_no-out-of-order`);
    if (it.marks !== 1) out.push(`${w} marks-not-1`);
    if (!isStr(it.question) || !isStr(it.answer) || !isStr(it.slo)) out.push(`${w} field-missing`);
    if (/[^\n]\s+\(([a-d]|i{1,3})\)/.test(it.question || '')) out.push(`${w} subparts-not-on-own-lines`);
    const all = `${it.question}\n${it.answer}`;
    if (set.digits === 'ur') {
      if (/[\u06F0-\u06F9]/.test(all)) out.push(`${w} urdu-digit-on-maths-paper`);
      out.push(...U.mathsBidiProblems(all).filter((x) => x !== 'unisolated-digits' && x !== 'typed-fraction').map((x) => `${w} ${x}`));
      out.push(...U.urduProblems(it.question, { homographs: false, izafat: false }).map((x) => `${w} ${x}`));
      out.push(...U.mathsTermProblems(it.question).map((x) => `${w} ${x}`));
      out.push(...R.mathsIsolateProblems(all).map((x) => `${w} ${x}`));
    } else if (/[۰-۹٠-٩]/.test(all) || URDU_LETTER.test(it.question || '')) out.push(`${w} urdu-on-english-paper`);
  });
  return [...out, ...reviewProblems(set.review, where)];
}

function sets(file, fn, ctx) {
  const list = Array.isArray(file.sets) ? file.sets : [];
  if (!list.length) return ['file sets-missing'];
  const ids = list.map((s) => s.id);
  const out = ids.length === new Set(ids).size ? [] : ['file duplicate-set-id'];
  return [...out, ...list.flatMap((s) => fn(s, ctx))];
}

/** Digit-only skeleton of every answer, to prove the two digit-script papers are the same items. */
const skeleton = (s) => (U.normalise(s.answer).match(/[0-9./]+/g) || []).join(' ');
function pairProblems(file) {
  const items = (s) => Object.values(s.examJson.unseen).flatMap((t) => Object.values(t).flat());
  const ur = file.sets.find((s) => s.digits === 'ur');
  const en = file.sets.find((s) => s.digits === 'en');
  if (!ur || !en) return ['file needs-one-ur-and-one-en-set'];
  const a = items(ur); const b = items(en);
  return a.length === b.length && a.every((x, i) => skeleton(x) === skeleton(b[i]) && x.slo === b[i].slo) ? [] : ['file ur-en-items-differ'];
}

function practiceProblems(file, { lang, testWords = new Set(), formTexts = [], formR4Rows = [] }) {
  const pieces = Array.isArray(file.pieces) ? file.pieces : [];
  const out = pieces.length === 8 ? [] : [`file pieces-not-8:${pieces.length}`];
  const formGrams = new Set(formTexts.flatMap((t) => gramsOf(t)));
  for (const r of RUNGS) if (pieces.filter((x) => x.rung === r).length !== 2) out.push(`file rung-${r}-not-2-pieces`);
  for (const pc of pieces) {
    const where = `piece ${pc.id || '?'}`;
    if (pc.review !== undefined || !file.review) out.push(...reviewProblems(pc.review, where));
    if (!isStr(pc.id) || !isStr(pc.title) || !isStr(pc.child_text) || !isStr(pc.teacher_note)) out.push(`${where} field-missing`);
    if (pc.group !== GROUPS[pc.rung]) out.push(`${where} group-wrong:${pc.group}`);
    if (/\((next rung|اگلا قدم):/i.test(pc.teacher_note || '')) out.push(`${where} teacher-note-next-rung`);
    out.push(...R.practiceR4Problems(pc, { lang, formR4Rows }).map((x) => `${where} ${x}`));
    const texts = [pc.title, pc.child_text, ...(pc.questions || []).map((q) => q.ask)].filter(isStr);
    for (const q of pc.questions || []) if (!isStr(q.ask) || !isStr(q.answer)) out.push(`${where} question-ask-or-answer-missing`);
    for (const t of texts) {
      if (RUNG_NAME.test(t)) out.push(`${where} rung-name-in-child-text`);
      out.push(...textProblems(t, pc.rung, lang).map((x) => `${where} ${x}`));
      for (const w of U.tokens(U.normalise(t))) if (testWords.has(w)) out.push(`${where} uses-test-word:${w}`);
      if (gramsOf(t).some((g) => formGrams.has(g))) out.push(`${where} shares-4gram-with-a-form`);
    }
  }
  const r4 = pieces.filter((x) => x.rung === 'R4' && isStr(x.child_text)).map((x) => [x.id, new Set(U.tokens(U.normalise(x.child_text)))]);
  for (let i = 0; i < r4.length; i++) for (let j = i + 1; j < r4.length; j++) {
    if ([...r4[i][1]].filter((t) => r4[j][1].has(t)).length > 1) out.push(`file r4-pieces-share-graphemes:${r4[i][0]},${r4[j][0]}`);
  }
  return file.review === undefined ? out : [...out, ...reviewProblems(file.review, 'file')];
}

function wordlistProblems(file, { lang }) {
  const t = file.test || []; const pr = file.practice || [];
  const out = [];
  const want = WORDLIST_SIZE[lang];
  if (want && (t.length !== want[0] || pr.length !== want[1])) out.push(`file sizes-not-${want.join('+')}:${t.length}+${pr.length}`);
  const ts = new Set(t.map(U.normalise));
  for (const w of pr) if (ts.has(U.normalise(w))) out.push(`file test-practice-overlap:${w}`);
  if (lang === 'ur') {
    for (const w of [...t, ...pr]) out.push(...U.urduProblems(w, { izafat: true }).map((x) => `word ${w} ${x}`));
    for (const w of [...t, ...pr]) if (U.WORDLIST_HOMOGRAPHS.has(w)) out.push(`word ${w} homograph:${w}`);
    if (Array.isArray(file.gol_he)) out.push(...U.golHeListProblems(file.gol_he).map((x) => `file ${x}`));
    if (Array.isArray(file.aspirate)) out.push(...U.aspirateListProblems(file.aspirate).map((x) => `file ${x}`));
  }
  return [...out, ...reviewProblems(file.review, 'file')];
}

/**
 * Problems in one data file. ctx: { lang, band, grade, testWords, formTexts, formR4Rows, blocklist }. The file kind comes
 * from its shape: sets + subject maths, sets, pieces, or test/practice word arrays.
 */
function checkFile(file, ctx = {}) {
  if (!file || file.version !== 'fln-v1') return ['file version-not-fln-v1'];
  let out;
  if (file.pieces) out = practiceProblems(file, ctx);
  else if (Array.isArray(file.test)) out = wordlistProblems(file, ctx);
  else if (file.subject === 'maths') out = [...sets(file, mathsSetProblems, { grade: file.grade }), ...(file.sets?.length ? pairProblems(file) : [])];
  else {
    out = sets(file, literacySetProblems, { lang: ctx.lang || file.lang, band: ctx.band || file.band });
    if ((ctx.lang || file.lang) === 'ur' && file.sets) out.push(...R.r4CrossFormPairProblems(file.sets).map((p) => `file ${p}`));
    if ((ctx.lang || file.lang) === 'ur' && file.sets) out.push(...R.r4CrossFormRunProblems(file.sets).map((p) => `file ${p}`));
  }
  if (ctx.blocklist) {
    const texts = JSON.stringify(file).match(/"[^"]{6,}"/g) || [];
    for (const t of texts) out.push(...U.exposureProblems(JSON.parse(`[${t}]`)[0].replace(/\\n/g, ' '), ctx.blocklist).map((x) => `exposure ${x}`));
  }
  return out;
}

module.exports = { checkFile, literacySetProblems, mathsSetProblems, practiceProblems, wordlistProblems, childFields, GROUPS, RUNGS, BANDS, MATHS_BANDS };
