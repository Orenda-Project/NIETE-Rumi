'use strict';
/**
 * bd-safqef.2 — the class report's last call for sittings that were answered but never finished.
 *
 *   finishAnsweredFor(shareCodeId) → n   every in_progress sitting on this class code with each of its questions
 *                                        answered is completed (web-quiz.service completeAnswered: the page's own
 *                                        scoring, write and events). A child who closed the page before the score is
 *                                        then in the teacher's report instead of shown as not having played.
 *
 * Called by the class report (video-quiz-report.service generate) before it reads the sittings. Never throws: a failed
 * read or write finishes nothing (0) and leaves one log line; the report then goes out as it would have.
 */
const supabase = require('../../config/supabase');
const { logToFile } = require('../../utils/logger');

const COLS = 'id, quiz_id, student_id, student_name, user_id, share_code_id, status, device_ref, '
  + 'correct_answers, total_questions_answered, mastery_percentage, completed_at, created_at, expires_at, invited_by_student_id';

async function finishAnsweredFor(shareCodeId) {
  if (!shareCodeId) return 0;
  try {
    const { data, error } = await supabase.from('quiz_sessions').select(COLS)
      .eq('share_code_id', shareCodeId).eq('status', 'in_progress');
    if (error) throw new Error(error.message);
    const WQ = require('./web-quiz.service');
    let n = 0;
    for (const s of (data || []).filter((r) => r.student_id && !r.user_id)) {
      if (await WQ.completeAnswered(s)) n += 1;
    }
    return n;
  } catch (e) {
    logToFile('⚠️ web quiz: answered sittings not finished before the report', { shareCodeId, error: String(e && e.message || e).slice(0, 160) }, 'warn');
    return 0;
  }
}

module.exports = { finishAnsweredFor };
