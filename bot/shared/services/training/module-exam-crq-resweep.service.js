'use strict';
/**
 * bd-hrurui — re-mark I-SAPS module exams whose written answer never got its mark.
 *
 * The portal marks a module exam's written answer (CRQ) in the background and only logs a failure
 * (quiz-delivery submitModuleExamPaper). Until it is marked the attempt sits 'pending_review' and the teacher
 * sees "Being graded" with no way to sit it again. When the model key's cap ran out on 25 Nov 05:05-05:44Z,
 * every such call failed and 18 attempts (14 teachers) stayed that way for days (ICT sheet, Middle and High TT
 * row 79). This sweep finds them and marks them again through markModuleExamCrq (same grader, same verdict,
 * silent).
 *
 * Bounded on purpose:
 *   - only attempts submitted MIN_AGE_MS..MAX_AGE_MS ago (the original background call is long over; 30 days reaches
 *     the exams stuck since 7 Nov; anything older is for scripts/release-isaps-held-attempts.js);
 *   - at most PER_TICK per run, oldest first;
 *   - an attempt that throws MAX_FAILURES times in this process is left alone until the next restart, so a
 *     deterministic failure cannot cost a model call every tick for a week.
 */
const { logToFile } = require('../../utils/logger');

const MIN_AGE_MS = 10 * 60 * 1000;
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const PER_TICK = 10;
const MAX_FAILURES = 3;
const READ_CAP = 100;

const processFailures = new Map();

/**
 * @param {object} [p]
 * @param {object} [p.supabase]
 * @param {function} [p.remark]   (attemptId) => Promise
 * @param {number} [p.now]
 * @param {Map} [p.failures]      attemptId -> failed tries in this process
 */
async function resweepUnmarkedModuleExamCrqs({
  supabase = require('../../config/supabase'),
  remark = id => require('./quiz-delivery.service').markModuleExamCrq(id),
  now = Date.now(),
  failures = processFailures,
} = {}) {
  const res = { seen: 0, candidates: 0, remarked: 0, failed: 0, given_up: 0 };
  const { data: attempts, error } = await supabase
    .from('training_assessment_attempts')
    .select('id, completed_at')
    .eq('status', 'pending_review')
    .eq('quiz_kind', 'grand')
    .gte('completed_at', new Date(now - MAX_AGE_MS).toISOString())
    .lte('completed_at', new Date(now - MIN_AGE_MS).toISOString())
    .order('completed_at', { ascending: true })
    .limit(READ_CAP);
  if (error) throw new Error(`crq resweep: read attempts: ${error.message}`);
  res.seen = (attempts || []).length;
  if (res.seen === 0) return res;

  const ids = attempts.map(a => a.id);
  const { data: answers, error: aErr } = await supabase
    .from('training_assessment_answers')
    .select('attempt_id, answer_text, answer_score')
    .in('attempt_id', ids);
  if (aErr) throw new Error(`crq resweep: read answers: ${aErr.message}`);
  const unmarked = new Set((answers || [])
    .filter(r => String(r.answer_text || '').trim() && (r.answer_score === null || r.answer_score === undefined))
    .map(r => r.attempt_id));
  const candidates = attempts.map(a => a.id).filter(id => unmarked.has(id));
  res.candidates = candidates.length;

  let done = 0;
  for (const id of candidates) {
    if (done >= PER_TICK) break;
    if ((failures.get(id) || 0) >= MAX_FAILURES) { res.given_up += 1; continue; }
    done += 1;
    try {
      await remark(id);
      res.remarked += 1;
    } catch (e) {
      failures.set(id, (failures.get(id) || 0) + 1);
      res.failed += 1;
      logToFile('⚠️ CRQ re-sweep: marking failed again', { attemptId: id, tries: failures.get(id), error: e && e.message }, 'warn');
    }
  }
  if (res.candidates > 0) logToFile('🔁 CRQ re-sweep', res);
  return res;
}

module.exports = { resweepUnmarkedModuleExamCrqs, MIN_AGE_MS, MAX_AGE_MS, PER_TICK, MAX_FAILURES };
