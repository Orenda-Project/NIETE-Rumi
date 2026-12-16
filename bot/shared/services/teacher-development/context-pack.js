'use strict';
/**
 * context-pack.js — the debrief context pack (queue #491, TDE v2 part 3). Pure: reports in, pack out; no I/O, no clock, no model.
 *
 * What the engine knows about ONE teacher, so a debrief can be built from it and not only from the visit just recorded:
 *   focus          the skill she is on (name, the day it began), or null
 *   skills[]       per skill: the newest reading, the last few readings (history), a trend word (up|down|flat|new|none), and her band
 *   last_hitl_at / last_dc_at   the day of the newest coach visit and the newest AI coaching report
 *   last_actions   { debrief, dc }: the previous debrief's commitment AND the DC commitment card (both by default)
 *   visit_reason   why this visit was recommended (part 2); null when there is none
 *
 * Band numbers (mean_level, level, avg_level, confidence) live in the PACK, for the judge and for tests. They are NEVER in what a
 * coach or a teacher can be shown: coachView() is the only thing handed to a notes or judge builder, and it has words and dates only.
 * Every tunable is a row in tde_engine_rules (context.*), defaults in standing.js RULE_DEFAULTS: never a constant here.
 * The prompt text that uses the pack is the operator's; nothing here writes a prompt.
 */
const engine = require('./engine');
const standing = require('./standing');

const TREND_DELTA = standing.RULE_DEFAULTS['context.trend_delta'];
const DAY = (iso) => (iso ? new Date(iso).toISOString().slice(0, 10) : null);

/** up / down / flat from the newest reading against the mean of the ones before it; new = one reading; none = no reading. */
function trendOf(readings, delta) {
  if (!readings.length) return 'none';
  if (readings.length === 1) return 'new';
  const latest = readings[readings.length - 1].mean_level;
  const before = readings.slice(0, -1);
  const mean = before.reduce((a, r) => a + r.mean_level, 0) / before.length;
  const d = latest - mean;
  if (d >= delta) return 'up';
  if (d <= -delta) return 'down';
  return 'flat';
}

function newest(reports, source) {
  let at = null;
  for (const r of reports) if (r.source === source && (at === null || Date.parse(r.report_at) > Date.parse(at))) at = r.report_at;
  return DAY(at);
}

/**
 * @param {object} a
 * @param {object} a.config      engine config (tde_* rows, config_v1.json shape)
 * @param {string} a.teacherId
 * @param {object[]} a.reports   the teacher's engine reports (tick-reports toReport), any order
 * @param {{skill_code?:string, indicator?:string, since?:string}|null} [a.focus]
 * @param {{debrief?:object|null, dc?:object|null}} [a.lastActions]
 * @param {object|null} [a.visitReason]  part 2's reason for this visit, as given
 * @param {string} [a.asOf]
 */
function buildPack({ config, teacherId, reports = [], focus = null, lastActions = {}, visitReason = null, asOf = null }) {
  const C = engine.prepareConfig(config);
  const delta = Number(C.rule('context.trend_delta'));
  const depth = Math.max(1, Math.min(Number(C.rule('context.history_readings')), Number(C.rule('standing.window_reports'))));
  const sources = String(C.rule('context.last_action_sources') || 'both');

  let state = engine.initialState();
  for (const r of [...reports].sort((a, b) => (Date.parse(a.report_at) - Date.parse(b.report_at)) || String(a.report_id).localeCompare(String(b.report_id)))) {
    state = engine.step(state, r, C).state;
  }
  const standings = engine.standingsFromState(state, C);

  const skills = C.skills.map((sk) => {
    const st = standings.find((s) => s.skill_code === sk.code) || {};
    const readings = (state.readings[sk.code] || []).slice(-depth).map((r) => ({ mean_level: r.mean_level, source: r.source, read_at: r.read_at }));
    return {
      skill_code: sk.code,
      name: sk.name_en,
      latest: readings.length ? readings[readings.length - 1] : null,
      readings,
      trend: trendOf(readings, delta),
      band: st.level === undefined ? null : st.level,
      avg_level: st.avg_level === undefined ? null : st.avg_level,
      n_reports: st.n_reports || 0,
    };
  });

  // A focus may arrive as a skill or, from focusFor(), as its one indicator: the config's map names the skill.
  const focusSkill = focus && (focus.skill_code || ((C.mapByRubric.fico_v6 || []).find((m) => m.indicator === focus.indicator) || {}).skill_code);
  const named = focusSkill ? C.skills.find((s) => s.code === focusSkill) : null;
  const la = lastActions || {};
  return {
    v: 1,
    teacher_id: teacherId,
    as_of: asOf,
    focus: named ? { skill_code: named.code, name: named.name_en, since: DAY(focus.since) } : null,
    skills,
    last_hitl_at: newest(reports, 'hitl'),
    last_dc_at: newest(reports, 'dc'),
    last_actions: {
      debrief: sources === 'dc' ? null : (la.debrief || null),
      dc: sources === 'debrief' ? null : (la.dc || null),
    },
    visit_reason: visitReason || null,
  };
}

/**
 * The only form a notes builder or the judge is handed: skill names, trend words, dates and the last promises. No level, mean,
 * band, score or confidence anywhere. `language` is reserved (names are English today; a skill's Urdu name is the caller's).
 */
function coachView(pack, language = 'en') { // eslint-disable-line no-unused-vars
  if (!pack) return null;
  const action = (a) => (a ? { action: a.action, at: a.at, ...(a.indicator ? { indicator: a.indicator } : {}) } : null);
  return {
    focus: pack.focus ? { name: pack.focus.name, since: pack.focus.since } : null,
    skills: pack.skills.filter((s) => s.trend !== 'none').map((s) => ({
      name: s.name,
      trend: s.trend,
      latest_source: s.latest ? s.latest.source : null,
      latest_at: s.latest ? DAY(s.latest.read_at) : null,
      readings: s.readings.length,
    })),
    last_hitl_at: pack.last_hitl_at,
    last_dc_at: pack.last_dc_at,
    last_actions: { debrief: action(pack.last_actions.debrief), dc: action(pack.last_actions.dc) },
    visit_reason: pack.visit_reason ? { ...pack.visit_reason } : null,
  };
}

module.exports = { buildPack, coachView, trendOf, TREND_DELTA };
