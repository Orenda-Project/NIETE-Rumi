/**
 * bd-arghnv.3 — a question with no stem is never served.
 *
 * The I-SAPS Level 2 seed read a stem line opening "A teacher…", "After…", "At…" as option A, and 43
 * active questions went in with question_text ''. Teachers met them in module exams and quick checks as
 * four options under no question. The rows are repaired and the seed is fixed; this is the rule every
 * paper is chosen through, so the next bad import cannot reach a teacher either.
 *
 * Applied at the selection layer (selectServedQuestions, selectPaperWithOneCrq) and where banks are
 * loaded and counted (loadQuestionBank, countActiveQuestions, the capstone loader, serve-paper, the
 * portal's question routes and "has a quiz" probes). Pinned by
 * tests/training/bd-arghnv-3-blank-stem-never-served.test.js.
 *
 * ZERO requires on purpose: the portal loads this file directly (the same precedent as
 * paper-marking.service.js), so the caller hands in its own logger.
 */

/** The one log line a skip writes, on either surface. */
const SKIP_MESSAGE = '⚠️ Question(s) with a blank stem skipped — never served (bd-arghnv.3)';

/** The log line for a row that has a key but no way to answer it. */
const MALFORMED_SKIP_MESSAGE = '⚠️ Question(s) with an answer key but no options skipped — never served (bd-0vd6x6)';

/**
 * bd-0vd6x6 — a row with an answer key, no options and no pictures is a broken MCQ.
 *
 * Genuine written questions carry no key (correct_option ''), and an image-option MCQ carries
 * option_images. The I-SAPS Level 1 Module 6 exam holds one such row from the source workbook,
 * 'Saturday Morning' (options [], correct_option 'C'). With no options it was read as a WRITTEN
 * question, so the paper draw served it as the exam's written question one time in five; nobody can
 * answer it, the written half scored 0, and 29 teachers failed an exam they had passed.
 *
 * A row loaded WITHOUT the options column, or without the correct_option column, says nothing about
 * itself and is kept (the thin-projection lesson, as in hasQuestionStem).
 *
 * @param {object} q training_questions row (or a projection of one)
 * @returns {boolean}
 */
function isKeyedWithoutOptions(q) {
  if (!q || typeof q !== 'object') return false;
  if (!Object.prototype.hasOwnProperty.call(q, 'options')) return false;
  if (!Object.prototype.hasOwnProperty.call(q, 'correct_option')) return false;
  if (!Array.isArray(q.options) || q.options.length > 0) return false;
  if (Array.isArray(q.option_images) && q.option_images.length > 0) return false;
  return typeof q.correct_option === 'string' && q.correct_option.trim() !== '';
}

/**
 * Does this row carry a question to ask?
 *
 * A row loaded WITHOUT a question_text column says nothing about its stem, so it is kept: a thin
 * projection read as "blank" would empty every bank (the same lesson as isOpenEndedQuestion's, where a
 * thin row was once read as a written question). Every serving path loads the column.
 *
 * @param {object} q training_questions row (or a projection of one)
 * @returns {boolean}
 */
function hasQuestionStem(q) {
  if (!q || typeof q !== 'object') return false;
  if (!Object.prototype.hasOwnProperty.call(q, 'question_text')) return true;
  return typeof q.question_text === 'string' && q.question_text.trim() !== '';
}

/**
 * The rows that can be served, in their order. When any is dropped, ONE line names them all.
 *
 * @param {object[]} rows
 * @param {{log?: function(string, object): void, where?: object}} [opts]
 *        log   the caller's logger, called as log(message, data); omitted = silent
 *        where context for the log line (quiz kind, module id, route …)
 * @returns {object[]}
 */
function servableQuestions(rows, { log, where } = {}) {
  const list = Array.isArray(rows) ? rows : [];
  const servable = list.filter((q) => hasQuestionStem(q) && !isKeyedWithoutOptions(q));
  if (servable.length !== list.length && typeof log === 'function') {
    const blank = list.filter((q) => !hasQuestionStem(q));
    const malformed = list.filter((q) => hasQuestionStem(q) && isKeyedWithoutOptions(q));
    if (blank.length > 0) {
      log(SKIP_MESSAGE, { ...(where || {}), questionIds: blank.map((q) => (q ? q.id : null)) });
    }
    if (malformed.length > 0) {
      log(MALFORMED_SKIP_MESSAGE, { ...(where || {}), questionIds: malformed.map((q) => q.id) });
    }
  }
  return servable;
}

module.exports = { SKIP_MESSAGE, MALFORMED_SKIP_MESSAGE, hasQuestionStem, isKeyedWithoutOptions, servableQuestions };
