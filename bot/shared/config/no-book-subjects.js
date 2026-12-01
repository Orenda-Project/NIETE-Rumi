'use strict';
/**
 * bd-0kkp3i (queue #338, operator 1 Dec) — Grade 11-12 subjects we coach and observe but hold NO book for.
 *
 * Education and Tarjuma-tul-Quran are subjects of FBISE's HSSC scheme (Grades XI-XII) that ICT's colleges teach. They
 * are named in the two places a lesson's subject is picked for the record: the Digital Coach (a teacher's own
 * recording) and HITL (a coach or principal observing). There is no textbook, lesson plan, library shelf or exam paper
 * behind them, so NOTHING that lists books reads this file: a lesson-plan picker, the library, the paper generator and
 * the class catalogue (`subjects` table, SUBJECT_LABELS) are untouched, and a pick of one of these opens no book.
 *
 * SOURCE OF THE NAMES — FBISE "Inclusive Scheme of Studies 2024" (https://www.fbise.edu.pk/Syllabus/Scheme-of-Studies.pdf,
 * implemented by FBISE circular No.0-5/FBISE/RES/CC/362, 27 Mar 2025), General Education: Higher Secondary School
 * Certificate (Grades XI-XII):
 *   - compulsory subject 4 "Translation of Holy Quran, List of Surahs / Ethics for Minorities" — FBISE's own notices and
 *     model papers call it "Tarjuma-tul-Quran" (assessment-frameworks notice; HSSC-II model paper "TARJUM QURAN 12");
 *   - elective no. 36 "Education" (Groups and Elective Subjects, Grades XI-XII).
 * The Urdu names are our drafts (FBISE publishes no Urdu scheme listing): تعلیم and ترجمۃ القرآن.
 *
 * `grades` scopes the subject: it is offered for these grades only, never for 6-10 where the board has no such subject.
 * `aliases` are the spellings a pick or an import may carry; subject-resolution reads them as registry spellings.
 * The two keys are stored as-is in visit_context.subject / conversation_state.teacher_class.subject_key.
 */

const NO_BOOK_SUBJECTS = Object.freeze([
  Object.freeze({
    key: 'education',
    grades: Object.freeze([11, 12]),
    en: 'Education',
    ur: 'تعلیم',
    aliases: Object.freeze(['education', 'تعلیم']),
  }),
  Object.freeze({
    key: 'tarjuma_tul_quran',
    grades: Object.freeze([11, 12]),
    en: 'Tarjuma-tul-Quran',
    ur: 'ترجمۃ القرآن',
    aliases: Object.freeze([
      'tarjuma_tul_quran', 'tarjuma tul quran', 'tarjuma-tul-quran', 'tarjumatulquran', 'tarjuma-ul-quran',
      'translation of holy quran', 'translation of the holy quran', 'ترجمۃ القرآن', 'ترجمہ قرآن',
    ]),
  }),
]);

const KEYS = Object.freeze(NO_BOOK_SUBJECTS.map((s) => s.key));

/** The grade-scoped subject with this key, or null. */
function byKey(key) {
  return NO_BOOK_SUBJECTS.find((s) => s.key === key) || null;
}

/** The subjects offered for this grade (a number or numeric string), in order. */
function forGrade(grade) {
  const g = Number(grade);
  return NO_BOOK_SUBJECTS.filter((s) => s.grades.includes(g));
}

/** Is this key a no-book subject, and is it offered for this grade? */
function offeredFor(key, grade) {
  const s = byKey(key);
  return Boolean(s) && s.grades.includes(Number(grade));
}

/** { '11': ['education', …], '12': [...] } — which no-book subjects each grade is offered (grades with none are absent). */
function byGrade() {
  const out = {};
  for (const s of NO_BOOK_SUBJECTS) {
    for (const g of s.grades) (out[g] = out[g] || []).push(s.key);
  }
  return out;
}

/** The subject's name in 'en' | 'ur' (anything else reads as English), or null for a key that is not one of these. */
function nameOf(key, lang = 'en') {
  const s = byKey(key);
  return s ? (lang === 'ur' ? s.ur : s.en) : null;
}

module.exports = { NO_BOOK_SUBJECTS, KEYS, byKey, forGrade, offeredFor, byGrade, nameOf };
