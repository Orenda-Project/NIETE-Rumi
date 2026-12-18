'use strict';
/**
 * Queue #498 — PREVIOUS_STEP for the ten-behaviour judge: "the step agreed at the last visit, or none".
 *
 * Taken from this teacher's most recent EARLIER debrief that the ten-behaviour judge scored, where it passed
 * teacher_own_step and wrote the step down. A teacher with no such debrief (every one, in the first weeks after the
 * switch) gets "none", and the judge marks the last-step review not applicable. Never throws.
 */
const supabase = require('../../../config/supabase');
const { logToFile } = require('../../../utils/logger');

/** @returns {Promise<string|null>} */
async function previousStepFor(session, db = supabase) {
  try {
    const teacherId = session && session.user_id;
    if (!teacherId || !session.created_at || String(teacherId) === String(session.observer_user_id)) return null;
    const { data, error } = await db
      .from('coaching_sessions')
      .select('id, created_at, teacher_own_step:analysis_data->observer_debrief->feedback->judge10->behaviours->teacher_own_step')
      .eq('user_id', teacherId)
      .eq('observation_type', 'leader_observation')
      .lt('created_at', session.created_at)
      .eq('analysis_data->observer_debrief->feedback->>rubric_version', '10')
      .order('created_at', { ascending: false })
      .limit(1);
    if (error) throw new Error(error.message);
    const own = data && data[0] && data[0].teacher_own_step;
    const step = own && own.verdict === 'pass' && typeof own.step === 'string' ? own.step.trim() : '';
    return step || null;
  } catch (err) {
    logToFile('⚠️ debrief judge v10: previous step lookup failed — using none', { error: err && err.message }, 'warn');
    return null;
  }
}

module.exports = { previousStepFor };
