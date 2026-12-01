'use strict';
/**
 * Practice door content checks. Pure. A child practises alone, at home, with no teacher and no lesson in front of
 * them, so a served question must (1) carry its own worked answer, (2) stand on its own, without the lesson, the
 * teacher or the book page, and (3) read at the child's grade. Grades 1-2 get no English set loose inside Urdu (an
 * English run inside Urdu must sit in a bidi isolate, language-protocol §9) and no grammar jargon anywhere; Grades 3-5
 * may meet a term in the question but not in the explanation they read after (bd-ek4vxb.5.1).
 */
const OPENER = /^\s*(that'?s (right|correct)|correct|exactly|excellent|absolutely|you got it|you'?re right|yes|well done|great( job)?|good job|بہت اچھے|بہت خوب|شاباش)\s*[!.,۔،]+\s*/i;
const LESSON = [
  /\b(the|your|our) teacher\b|\b(in|from|during) (the|this|our|today'?s) (lesson|class|activity|task)\b|\b(activit(?:y|ies)|task) from\b|\btextbook\b|\bas taught\b|\breport inspector\b|\b(on|see|at) page\b|\bp\.\s?\d+/i,
  /سبق|استاد|استانی|ٹیچر|صفحہ|سرگرمی/,
  /\b[A-Z][a-z]+'s (story|poem|song|trip)\b|\b(the|this|our) (story|poem)\b/i,
];
const HARD = /معقول|linking verb|superlative|comparative|syllable/i;
const ISOLATE = /[⁦⁧⁨][^⁩]*⁩/g;
const URDU = /[؀-ۿ]/;
const LATIN = /[A-Za-z]/;

const str = (s) => (typeof s === 'string' ? s.trim() : '');

/** The question's own answer for the child: the right-answer feedback without its praise opener, else the explanation. */
function workedOf(q) {
  if (!q) return null;
  const fb = q.option_feedback && typeof q.option_feedback === 'object' ? str(q.option_feedback.correct) : '';
  const body = fb.replace(OPENER, '').trim();
  return body || str(q.explanation) || null;
}

const textsOf = (item) => [item.text, ...Object.values(item.options || {}), item.worked].map(str).filter(Boolean);

const lessonBound = (item) => textsOf(item).some((t) => LESSON.some((re) => re.test(t)));

const gradeOf = (g) => parseInt(String(g == null ? '' : g).replace(/\D+/g, ''), 10);

function tooHard(item, grade) {
  const g = gradeOf(grade);
  if (g <= 2) {
    return textsOf(item).some((t) => HARD.test(t) || (() => { const s = t.replace(ISOLATE, ''); return URDU.test(s) && LATIN.test(s); })());
  }
  return HARD.test(str(item.worked));
}

const fitFor = (item, grade) => Boolean(str(item.worked)) && !lessonBound(item) && !tooHard(item, grade);

const plain = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** The word (or words) a question teaches: its right option, as plain lowercase words; '' when there is none. */
function targetOf(item) {
  const o = item.options || {};
  return Object.prototype.hasOwnProperty.call(o, item.correct) ? plain(o[item.correct]) : '';
}

const wordsOf = (s) => ` ${plain(s)} `;

module.exports = { workedOf, lessonBound, tooHard, fitFor, targetOf, wordsOf };
