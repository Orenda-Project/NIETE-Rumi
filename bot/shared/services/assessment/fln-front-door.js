/**
 * The "Which test?" choice in the assessment generator (bd-zf49au.5, TASK-399).
 *
 * A teacher who picks Grade 1-5 English, Urdu or Maths is asked one more question: a chapter test,
 * or the ready FLN check. This file holds every decision about that question, so the Flow endpoint
 * only has to ask it. Nothing here runs unless assessment_fln_fixed_sets is on.
 *
 * Reading has two ready sets per class band; she is never asked which one: the first request gets
 * the first set, the next request the second, then the first again. Maths has one set per class and
 * kind of digits, so every request gets that one (bd-zf49au.10). Which is true is read from the sets.
 */
const Fixed = require('./fln-fixed-set');

const { FLN_SWITCH } = Fixed;

const FLN_SUBJECTS = ['english', 'urdu', 'maths'];
const SUBJECT_NAME = { english: 'English', urdu: 'Urdu', maths: 'Maths' };
const DIGITS_NAME = { en: 'English', ur: 'Urdu' };
const ROUND_TTL_SECONDS = 180 * 24 * 60 * 60;

const CHAPTER = { id: 'chapter', title: 'Chapter test' };
const READING = [CHAPTER, { id: 'fln', title: 'FLN reading check' }];
const NUMBERS = [
  CHAPTER,
  { id: 'fln_en', title: 'FLN number check (English digits)' },
  { id: 'fln_ur', title: 'FLN number check (Urdu digits)' },
];

/** Grades 1-5, English / Urdu / Maths, on the ICT books (the sets were written for those). */
function eligible({ grade, subject, curriculum } = {}) {
  const g = Number(grade);
  return Number.isInteger(g) && g >= 1 && g <= 5
    && FLN_SUBJECTS.includes(subject)
    && (!curriculum || curriculum === 'ict');
}

/** Eligible AND the switch is on. A failed settings read means "not offered". */
async function offered(spec) {
  if (!eligible(spec)) return false;
  try {
    const { isFlagEnabled } = require('../../config/feature-flags');
    return typeof isFlagEnabled === 'function' ? Boolean(await isFlagEnabled(FLN_SWITCH)) : false;
  } catch {
    return false;
  }
}

/** The radio options for one subject (a fresh copy, so a caller cannot change the list). */
function kinds(subject) {
  return (subject === 'maths' ? NUMBERS : READING).map((k) => ({ ...k }));
}

/** What her answer means. `fln: null` is the ordinary chapter test. */
function pick(subject, kindId) {
  if (!kinds(subject).some((k) => k.id === kindId)) return { ok: false };
  if (kindId === 'chapter') return { ok: true, fln: null };
  if (kindId === 'fln') return { ok: true, fln: {} };
  return { ok: true, fln: { digits: kindId === 'fln_ur' ? 'ur' : 'en' } };
}

function label(subject, fln) {
  if (subject !== 'maths') return 'FLN reading check';
  return `FLN number check (${DIGITS_NAME[(fln && fln.digits) || 'en']} digits)`;
}

/** Is there a second ready set for this class and subject? Asked of the sets, never assumed. */
function hasSecondSet(state) {
  try {
    const key = Fixed.setKey({ grade: Number(state.grade), subject: state.subject, digits: (state.fln && state.fln.digits) || undefined });
    return Boolean(key && Fixed.buildRoundPack({ sets: Fixed.listSets(key), round: 2, setKey: key }));
  } catch {
    return false;
  }
}

/** The last screen, in her words. */
function recap(state) {
  return [
    `Grade ${state.grade} · ${SUBJECT_NAME[state.subject] || state.subject}`,
    label(state.subject, state.fln),
    `A ready check, not made from a chapter.${hasSecondSet(state) ? ' Ask again to get the second set.' : ''}`,
  ].join('\n');
}

const roundKey = (userId, grade, subject) => `assessment_fln_round:${userId}:${grade}:${subject}`;
/** The second set only follows the first, and only where a second set exists. */
const nextRound = (last, second = true) => (second && Number(last) === 1 ? 2 : 1);

/** The mark on the job that makes the worker serve the ready set instead of writing a paper. */
function scopeOf(fln, round) {
  return { kind: 'fln', round, ...(fln && fln.digits ? { digits: fln.digits } : {}) };
}

/**
 * Shape the session for an FLN request and say which set is next. The request still names the
 * book's first chapter: the worker loads a book source before it looks at anything else, and if
 * the ready set cannot be served that chapter is what an ordinary paper falls back to.
 */
async function prepareSubmit(state, { listChapters, redis }) {
  const chapters = await listChapters({ grade: state.grade, subject: state.subject, curriculum: state.curriculum });
  const first = chapters && chapters[0];
  if (!first) throw new Error('FLN check: this book has no chapter to anchor the request');
  Object.assign(state, {
    chapterNumbers: [first.chapterNumber],
    chapterTitles: [first.title || null],
    chapterNumber: null,
    chapterTitle: null,
    pageRanges: null,
    contentSource: 'unseen',
    questionTypes: null,
    pickedTypes: null,
    seenTypes: null,
  });
  let last = null;
  try { last = await redis.get(roundKey(state.userId, state.grade, state.subject)); } catch { /* first set */ }
  return scopeOf(state.fln, nextRound(last, hasSecondSet(state)));
}

/** After the job is queued: remember which set she just got. Best effort. */
async function rememberRound(state, scope, redis) {
  try {
    await redis.set(roundKey(state.userId, state.grade, state.subject), scope.round, ROUND_TTL_SECONDS);
  } catch { /* she gets the first set again next time */ }
}

module.exports = {
  FLN_SUBJECTS, eligible, offered, kinds, pick, label, recap, hasSecondSet,
  roundKey, nextRound, scopeOf, prepareSubmit, rememberRound,
};
