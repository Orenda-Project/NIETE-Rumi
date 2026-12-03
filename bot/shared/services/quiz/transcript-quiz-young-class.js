'use strict';
/**
 * GRADES 1-2 READ A QUIZ DIFFERENTLY (bd-ek4vxb.6). Pure. Stated once here and used by the author contract, the
 * validator and the targeted rewrite, so the three cannot drift.
 *
 * - No grammar or textbook jargon (linking verb, superlative, syllable, معقول) in anything a Grade 1-2 child reads, in
 *   any language: the question asks with an example instead.
 * - In an Urdu quiz, an English word the child is learning is a quoted atom («cat»), never loose English prose inside
 *   an Urdu sentence («کیا do you like doing?»).
 * - Every English run inside an Urdu field is set in a left-to-right isolate, LRI U+2066 … PDI U+2069
 *   (language-protocol §9.2), once, at the insert of the stored rows, never by the model.
 *
 * The practice door (test-practice/content.js) filters on the same jargon list, so a bad item it would refuse is one
 * the generator now rewrites before it is stored.
 */
const YOUNG_JARGON = /معقول|linking verb|superlative|comparative|syllable/i;

const LRI = '⁦';
const PDI = '⁩';
const ISOLATE = /[⁦-⁨][^⁩]*⁩/g;
const BIDI_ISOLATE_CHARS = /[⁦-⁩]/g;
// Maths ($…$, \(…\), \[…\]) and a run already isolated are never touched.
const PROTECTED = /(\$[^$]*\$|\\\([\s\S]*?\\\)|\\\[[\s\S]*?\\\]|[⁦-⁨][^⁩]*⁩)/;
const MATH = /\$[^$]*\$|\\\([\s\S]*?\\\)|\\\[[\s\S]*?\\\]/g;
// One English run: starts on a letter, keeps its own words, spaces and punctuation, ends on a letter, digit or its
// own closing mark, so the run's full stop or question mark stays inside its isolate (§9.6).
const RUN = /[A-Za-z](?:[A-Za-z0-9'’\-,.!?;: _]*[A-Za-z0-9.!?'’_])?/g;
const URDU_LETTER = /(?=\p{L})\p{Script=Arabic}/u;
const QUOTED = /«[^»]*»|"[^"]*"|“[^”]*”|‘[^’]*’/g;

/** A Grade 1-2 (or pre-school) class: kg/prep words, or every grade number in the band is 1 or 2. */
function isYoungClass(gradeBand) {
  const g = String(gradeBand == null ? '' : gradeBand).toLowerCase();
  if (/\b(kg|k|prep|nursery|ecce|katchi)\b/.test(g)) return true;
  const nums = (g.match(/\d+/g) || []).map(Number);
  return nums.length > 0 && nums.every((k) => k <= 2);
}

const firstRun = (s) => { const m = String(s).match(RUN); return m ? m[0].trim() : null; };
// English PROSE, not a term of record: three words or more, or a run that ends its own sentence. One or two words
// ("cat", "proper fraction") is a term of record and stays in line (language-protocol §9.5).
const isProse = (run) => run.split(/\s+/).filter(Boolean).length >= 3 || /[.!?]$/.test(run);
const firstProse = (s) => (String(s).match(RUN) || []).map((r) => r.trim()).find(isProse) || null;

/**
 * The first English run set loose inside an Urdu line, or null. A quoted span holding only English is an atom, not
 * loose; a quoted span mixing Urdu and English («کیا do you like doing?») is loose; outside quotes only English prose
 * is loose, never a one- or two-word term. Maths and isolated runs are left
 * out. A line with no Urdu letter has nothing to be loose inside.
 */
function looseEnglish(text) {
  if (typeof text !== 'string' || !text) return null;
  const s = text.replace(ISOLATE, ' ').replace(MATH, ' ');
  if (!URDU_LETTER.test(s)) return null;
  let mixed = null;
  const rest = s.replace(QUOTED, (span) => {
    if (!mixed && URDU_LETTER.test(span)) mixed = firstRun(span);
    return ' ';
  });
  return mixed || firstProse(rest);
}

const childFields = (q) => {
  const fb = (q && q.option_feedback) || {};
  return [q && q.question, ...(Array.isArray(q && q.options) ? q.options : []), q && q.explanation, fb.correct,
    ...Object.values(fb.wrong || {})].filter((t) => typeof t === 'string' && t);
};

/**
 * The Grade 1-2 faults in one question (read as the child sees it), each q-prefixed so the rewrite can repair it in
 * place and the salvage can drop the question rather than the quiz. Nothing outside Grades 1-2.
 */
function youngClassErrors(q, i, { language, gradeBand } = {}) {
  if (!isYoungClass(gradeBand)) return [];
  const errs = [];
  const texts = childFields(q);
  const jargon = texts.map((t) => t.match(YOUNG_JARGON)).find(Boolean);
  if (jargon) {
    errs.push(`q${i}: YOUNG_JARGON — "${jargon[0]}" is a grammar or textbook word a Grade 1-2 child does not know; ask with an example instead and leave the word out`);
  }
  if (language === 'ur') {
    const loose = texts.map(looseEnglish).find(Boolean);
    if (loose) {
      errs.push(`q${i}: URDU_LOOSE_ENGLISH — "${loose}" is English set loose inside an Urdu sentence; write it in Urdu, or if the child is learning that English word, put the English word alone in quotes («cat»)`);
    }
  }
  return errs;
}

/** Each English run inside an Urdu line, wrapped in LRI … PDI. Maths and runs already isolated are left alone. */
function isolateLatin(text) {
  if (typeof text !== 'string' || !text || !URDU_LETTER.test(text.replace(MATH, ' '))) return text;
  return text.split(PROTECTED).map((part, k) => (k % 2 ? part : part.replace(RUN, (m) => `${LRI}${m}${PDI}`))).join('');
}

const stripText = (t) => (typeof t === 'string' ? t.replace(BIDI_ISOLATE_CHARS, '') : t);

function mapChildFields(q, fn) {
  if (!q || typeof q !== 'object') return q;
  const out = { ...q, question: fn(q.question) };
  if (Array.isArray(q.options)) out.options = q.options.map(fn);
  if ('explanation' in q) out.explanation = fn(q.explanation);
  if (q.option_feedback && typeof q.option_feedback === 'object') {
    const fb = q.option_feedback;
    const wrong = {};
    Object.entries(fb.wrong || {}).forEach(([k, v]) => { wrong[k] = fn(v); });
    out.option_feedback = { ...fb, correct: fn(fb.correct), ...(fb.wrong ? { wrong } : {}) };
  }
  return out;
}

/** The question with every English run in its child fields isolated (teacher fields untouched). */
const isolateQuestion = (q) => mapChildFields(q, isolateLatin);
/** The question with the isolates taken out of its child fields, so every check reads the text as authored. */
const stripIsolates = (q) => mapChildFields(q, stripText);
const ROW_TEXT = ['question_text', 'option_a', 'option_b', 'option_c', 'option_d', 'explanation', 'misconception_feedback'];

function isolateRow(row) {
  const out = { ...row };
  ROW_TEXT.forEach((k) => { if (k in row) out[k] = isolateLatin(row[k]); });
  const fb = row.option_feedback;
  if (fb && typeof fb === 'object') {
    const wrong = {};
    Object.entries(fb.wrong || {}).forEach(([k, v]) => { wrong[k] = isolateLatin(v); });
    out.option_feedback = { ...fb, correct: isolateLatin(fb.correct), ...(fb.wrong ? { wrong } : {}) };
  }
  return out;
}

/**
 * The quiz_questions rows as they are stored: in an Urdu (right-to-left) quiz every English run in a child column is
 * isolated; any other language is untouched. Applied once, at the insert, so every check and every model prompt
 * before it reads the text as authored.
 */
function isolateRows(rows, language) {
  if (language !== 'ur') return rows;
  return rows.map(isolateRow);
}

/** The author and rewrite rule, only for a Grade 1-2 quiz. */
function youngClassRule() {
  return 'GRADES 1-2 (this class): no grammar or textbook words in any field the child reads — never "linking verb", "superlative", "comparative", "syllable", "noun", "verb", "معقول" — ask with an example instead ("Which word names an animal?", not "Which word is a noun?"). In an Urdu quiz, never set English words loose inside an Urdu sentence («کیا do you like doing?» is wrong): write the sentence in Urdu, and where the child is learning an English word or sentence, put the English alone in quotes, with no Urdu inside the quotes — «cat», «What do you like doing?».';
}

module.exports = {
  YOUNG_JARGON, isYoungClass, looseEnglish, youngClassErrors, isolateLatin, isolateQuestion, isolateRows, stripIsolates,
  youngClassRule,
};
