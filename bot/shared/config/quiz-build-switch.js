'use strict';
/**
 * One switch that stops every NEW quiz build: app_settings `quiz_new_builds` = "off".
 *
 * Read before any model call, and before any offer of a quiz that could not be made:
 *   - transcript-quiz-generate processQuiz: the one step that writes a quiz from a recording, a lesson plan or a
 *     class's evening round. A queued build is stopped when its job starts, and a redelivered job is checked again;
 *     a build already past the check finishes, and a written quiz that is only being handed over is never stopped.
 *   - transcript-quiz-offer processOffer: a recording's offer reads the lesson with the quiz model before any quiz
 *     job exists, so the first check alone would leave those calls running.
 *   - quiz-retest-sweep: nobody asks for a retest, so none is made while builds are off.
 *   - lp-quiz-offer send(): the 15:00 offer is not sent, since a yes could only end in "could not start".
 *
 * Only exactly "off" stops builds. No row, any other value, or a read that fails: builds run, and a failed read is
 * logged. Not cached, so a change reaches the next build at once.
 */
const supabase = require('./supabase');
const { logToFile } = require('../utils/logger');
const { logEvent } = require('../utils/structured-logger');

const QUIZ_NEW_BUILDS_KEY = 'quiz_new_builds';
/** The reason a stopped build carries: `quizzes.meta.error`, or `skip_reason` on an offer's row. */
const BUILDS_OFF = 'builds_off';

/** @returns {Promise<boolean>} true only when the switch is exactly "off". Never throws. */
async function newBuildsOff() {
  try {
    const { data, error } = await supabase.from('app_settings').select('value').eq('key', QUIZ_NEW_BUILDS_KEY).maybeSingle();
    if (error) throw new Error(error.message);
    let value = data ? data.value : null;
    if (typeof value === 'string') {
      try { value = JSON.parse(value); } catch (_) { /* a plain string */ }
    }
    return value === 'off';
  } catch (err) {
    logToFile('❌ quiz build switch: could not be read, so builds run', { error: err.message }, 'error');
    logEvent('quiz_builds.switch_unreadable', { error: err.message });
    return false;
  }
}

/** One event per stopped build, for the monitor. No ids: it is only ever counted. */
function logStopped(step, quizSource, round = false) {
  logEvent('quiz_builds.stopped', { step, quiz_source: quizSource, round });
}

const oneLess = (meta, key, floor) => (Number(meta[key]) > floor ? { [key]: Number(meta[key]) - 1 } : {});

/**
 * The row's meta with the try this build used given back, so a stopped build costs nothing:
 *   - "Make it again" in /quiz (at most 2): only a row a teacher remade (`remade_at`). A retest also carries
 *     remakes 1, but there it means "write new questions";
 *   - an evening round's tries (3 an evening; the first is 1);
 *   - the report page's "Try again" (at most 2), when this build was started from the page.
 */
function giveBackTry(meta, { round = false, page = false } = {}) {
  return {
    ...meta,
    ...(meta.remade_at ? oneLess(meta, 'remakes', 0) : {}),
    ...(round ? oneLess(meta, 'attempts', 1) : {}),
    ...(page ? oneLess(meta, 'page_remakes', 0) : {}),
  };
}

module.exports = { QUIZ_NEW_BUILDS_KEY, BUILDS_OFF, newBuildsOff, logStopped, giveBackTry };
