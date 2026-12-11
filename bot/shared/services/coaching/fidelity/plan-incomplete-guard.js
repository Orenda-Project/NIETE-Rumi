'use strict';
/**
 * A plan the teacher uploaded that covers only part of the lesson is "not scored", never a percentage.
 *
 * When a teacher pastes or uploads a fragment of her plan, the grader scores the lesson against the fragment: a
 * two-step fragment can score 100%, and a three-step one can score 16.7% while she taught the part that was never
 * pasted. An uploaded plan that yields fewer than MIN_UPLOADED_MOVES moves is decided here, before any model call,
 * with the same blob shape as the no-timestamps guard: every move not_adjudicable, fidelity_pct null,
 * recording_unusable true (the marker the governed SQL and the dashboards use to leave a session out of averages),
 * and moderators.note 'plan_incomplete' so teacher-facing readers give the plan as the reason, not the recording.
 * Library plans are whole and are never checked.
 *
 *   app_settings.lp_fidelity_plan_incomplete_guard    true = on for every session
 *   no row, any other value (text "true", a list, a map), or a failed read = OFF (today's behaviour)
 *
 * 30 s cache, so a flip shows within half a minute with no deploy. Undo: delete the row or set it to false.
 */

const KEY = 'lp_fidelity_plan_incomplete_guard';
const MIN_UPLOADED_MOVES = 4;
const NOTE = 'plan_incomplete';
const TTL_MS = 30 * 1000;

let cache = null;
function getCache() {
  if (cache) return cache;
  const { cachedSwitch } = require('../../settings/switch-cache');
  cache = cachedSwitch({
    ttlMs: TTL_MS,
    off: false,
    read: async () => {
      const supabase = require('../../../config/supabase');
      const { data, error } = await supabase.from('app_settings').select('key,value').eq('key', KEY);
      if (error) throw new Error(error.message || 'app_settings read failed');
      const row = (data || [])[0];
      return Boolean(row && row.value === true);
    },
    log: (err) => {
      try { require('../../../utils/logger').logToFile('plan-incomplete guard: settings lookup failed — guard off', { error: err.message }, 'error'); } catch (_) { /* never throws */ }
    },
  });
  return cache;
}

/** Is the guard on? Never throws: false on any failure. */
async function isPlanIncompleteGuardOn(now = Date.now()) {
  try {
    return (await getCache().get(now)) === true;
  } catch (_) {
    return false;
  }
}

/** Does this uploaded move list cover too little of the lesson to score? */
function isPlanIncomplete(moves) {
  return Array.isArray(moves) && moves.length > 0 && moves.length < MIN_UPLOADED_MOVES;
}

/**
 * The not-scored blob for a partial uploaded plan. The orchestrator passes in what it already has.
 * @param {object} p { moves, scoreFidelity, meta, uploadHash, recording, runsRequested }
 */
function planIncompleteBlob({ moves, scoreFidelity, meta = {}, uploadHash = null, recording = null, runsRequested = 1 }) {
  const verdicts = moves.map((m) => ({
    move_id: m.move_id, verdict: 'not_adjudicable', evidence: '', evidence_translation: '',
    rationale: 'The plan shared covers only part of the lesson, so the lesson was not checked against it.',
  }));
  const analysis = scoreFidelity(moves, verdicts, { moderators: { plan_navigability: null, note: NOTE } });
  return {
    status: 'ok',
    source: 'uploaded',
    lesson_id: meta.lesson_id || null,
    upload_hash: uploadHash,
    meta,
    ...analysis,
    narrative: null,
    language_note: `The uploaded plan yielded ${moves.length} step(s), fewer than ${MIN_UPLOADED_MOVES}; the lesson was not graded.`,
    model: null,
    reasoning_effort: null,
    recording,
    runs: [],
    runs_requested: runsRequested,
    spread: null,
    missing_verdicts: 0,
    photo_citations: null,
    unusable_guard: NOTE,
    graded_at: null,
  };
}

function _resetCache() { if (cache) cache.reset(); }

module.exports = { KEY, MIN_UPLOADED_MOVES, NOTE, isPlanIncompleteGuardOn, isPlanIncomplete, planIncompleteBlob, _resetCache };
