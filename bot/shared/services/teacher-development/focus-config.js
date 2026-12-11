'use strict';
/**
 * Queue #444 (bd-edo026) — the per-teacher SKILL FOCUS of the Skills Development experiment, as config.
 *
 * One app_settings row, `sd_focus`: a map of "user:<users.id>" to the focus that teacher is on.
 *
 *   {"user:<uuid>": {"indicator":"C1","report":"v1","debrief":"v1"}}
 *   {"user:<uuid>": true}                the default focus: Quality Questioning (C1), the v1 report and debrief
 *
 * - `indicator`  a Digital Coach FICO17 v6 code (the 11 the DC scores: C1 C2 C4 C6 C8 D1 D5 F1-F4). Quality Questioning
 *                is C1. Switching the experiment's skill later is an UPDATE of this row, not a deploy.
 * - `report`     which focused DC report design (focus-report/versions.js); `debrief` which targeted debrief prompt
 *                (observe/focus-debrief/versions.js). Unknown version → v1.
 *
 * ONLY "user:" keys count. "*", a region, an organisation or a role key puts nobody on a focus: the focused report and
 * debrief are for named accounts, so no wildcard can ever put the live prompts of everyone else behind this switch.
 * Read the way fico_dc_rubric is read: fail closed (any problem = no focus = the normal report), 30 s cache, a failed
 * read kept 30 s too (settings/switch-cache).
 */

const supabase = require('../../config/supabase');
const { logToFile } = require('../../utils/logger');
const { cachedSwitch } = require('../settings/switch-cache');

const tde = require('./tde-gate');
const { KEY, TTL_MS, DEFAULT_INDICATOR, REPORT_VERSIONS, DEBRIEF_VERSIONS, norm, parseFocusMap, isCoachVisit } = require('./focus-parse');

const cache = cachedSwitch({
  ttlMs: TTL_MS,
  off: () => new Map(),
  read: async () => {
    const { data, error } = await supabase.from('app_settings').select('key,value,created_at').eq('key', KEY);
    if (error) throw new Error(error.message || 'app_settings read failed');
    const row = (data || []).find((r) => r && r.key === KEY);
    return parseFocusMap(row ? row.value : null, { rowDate: row ? row.created_at : null });
  },
  log: (err) => logToFile('sd focus switch: settings lookup failed — treating as no focus', { error: err.message }, 'error'),
});

/**
 * The focus a teacher is on ({indicator, reportVersion, debriefVersion[, since, sinceSource]}), or null: no row, not on it,
 * or any failure. Queue #382: a teacher enrolled in the Teacher Development Engine (tde_live on) gets TDE's focus instead
 * (tde-gate.js; a skill with no or several indicators is refused = null); everyone else takes the sd_focus path below.
 */
async function focusFor(userId) {
  if (!userId) return null;
  try {
    const fromTde = await tde.lookup(userId);
    if (fromTde !== undefined) return fromTde;
    const map = await cache.get();
    return (map && map.get(norm(String(userId)))) || null;
  } catch (_) {
    return null;
  }
}

/**
 * The focus for ONE Digital Coach recording. Only a teacher's own FICO17 v6 recording of the 11 (indicator_set
 * 'dc11', no /observe2 record) can carry a focused report: V3 and every coach visit are never focused.
 */
async function focusForAnalysis(userId, analysis) {
  if (!analysis || analysis.indicator_set !== 'dc11' || analysis.observe2) return null;
  return focusFor(userId);
}

/**
 * The focus for ONE coach visit (HITL, FICO17 v6, /observe or /observe2): the report the teacher is sent when the coach's
 * visit ends (operator 11 Dec: "the hitl's end report to send to the teacher ... needs to be the focused one as well").
 * Null for any other analysis (a DC recording is focusForAnalysis's, V3/v5 and FDE visits are never focused).
 */
async function focusForCoachVisit(userId, analysis) {
  if (!isCoachVisit(analysis)) return null;
  return focusFor(userId);
}

module.exports = {
  KEY, DEFAULT_INDICATOR, REPORT_VERSIONS, DEBRIEF_VERSIONS, parseFocusMap, focusFor, focusForAnalysis, focusForCoachVisit,
  tde, _cache: cache,
};
