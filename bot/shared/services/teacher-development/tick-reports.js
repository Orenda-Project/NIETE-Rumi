'use strict';
/**
 * tick-reports.js — a coaching_sessions row -> the report the engine steps (queue #489, TDE v2 tick). Pure.
 * The same rules as the T2 export that built the 100-teacher snapshot (bd-epxj54.2, export_reports.sql), so the nightly tick and the
 * replay read a session the same way:
 *   fico17_v6    domains.*.indicators[].result  (final; the coach's where a coach set it)
 *   fico         domains.*.indicators[].score   (not applicable -> null)
 *   fico_s_v1_2  levels.<id>.result
 * 1-4 are kept; NA / IE / empty -> null. source: an observer on the session = hitl (coach visit), otherwise dc (AI coaching).
 * report_at = analysis_completed_at, else completed_at, else created_at.
 */
const FRAMEWORKS = ['fico', 'fico17_v6', 'fico_s_v1_2'];
const STATUSES = ['completed', 'observer_review_complete'];
const RUBRIC = { fico17_v6: 'fico_v6', fico: 'fico_legacy', fico_s_v1_2: 'fico_s_mh' };

const level = (v) => (['1', '2', '3', '4'].includes(String(v)) ? Number(v) : null);

function indicatorsOf(data) {
  const out = [];
  const domains = data && typeof data.domains === 'object' && data.domains ? Object.values(data.domains) : [];
  for (const d of domains) {
    if (d && Array.isArray(d.indicators)) out.push(...d.indicators.filter((i) => i && typeof i === 'object'));
  }
  return out;
}

/** { indicator: 1-4 | null } for one session's analysis, or null when the framework is unknown or there is no analysis. */
function extractLevels(framework, data) {
  if (!data || typeof data !== 'object' || !FRAMEWORKS.includes(framework)) return null;
  const levels = {};
  if (framework === 'fico_s_v1_2') {
    for (const [id, v] of Object.entries(data.levels || {})) levels[id] = level(v && v.result);
    return levels;
  }
  for (const i of indicatorsOf(data)) {
    if (framework === 'fico17_v6') levels[i.id] = level(i.result);
    else levels[i.id] = level(i.score) !== null && i.applicable !== false ? level(i.score) : null;
  }
  return levels;
}

/** The engine's report, or null when the row is not a genuine report. */
function toReport(row) {
  if (!row || row.duplicate_of_session_id) return null;
  const levels = extractLevels(row.framework, row.analysis_data);
  if (!levels) return null;
  const at = row.analysis_completed_at || row.completed_at || row.created_at;
  if (!at) return null;
  return {
    report_id: row.id,
    source: row.observer_user_id ? 'hitl' : 'dc',
    rubric: RUBRIC[row.framework],
    report_at: new Date(at).toISOString(),
    levels,
  };
}

module.exports = { FRAMEWORKS, STATUSES, RUBRIC, extractLevels, toReport };
