'use strict';
/**
 * visit-need.js — does this teacher need a HITL visit tonight, and why? (queue #490, TDE v2 part 2). Pure: no database, no clock, no send.
 *
 * The nightly tick hands it what the engine just decided (events), the engine state, the standings, and the date of the teacher's last HITL
 * observation (by ANY coach or principal). It answers { needs_visit, reasons, primary, due_on }. The six reasons are the candidate list in the
 * TDE v2 doc ("HITL visit recommendation"):
 *
 *   escalate_coach   the engine escalated a stuck focus (event escalate_coach)
 *   severe_slip      a cleared skill fell `severe` bands (event regression_queued with payload.severe)
 *   inactive         no AI coaching (DC) in X days (event inactive, X = inactivity.days_without_dc)
 *   new_focus        a focus is starting (event focus_set / focus_switched)
 *   no_hitl          no HITL visit in Y days (Y = visit.no_hitl_days, default 21), or never visited
 *   low_confidence   the standing of the focus skill (else the best skill) rests on too few readings (confidence < visit.low_confidence_below)
 *
 * EVERY number is a tde_engine_rules row, never a constant here: visit.enabled, visit.reasons (which are on, and their rank), visit.no_hitl_days,
 * visit.low_confidence_below, visit.due_days ({ reason: days, default: days }). A config without these rows runs on DEFAULTS, which are also what
 * the migration seeds (tests/teacher-development/tick-backfill.test.js keeps the two equal). The decision is a PROPOSAL of the doc until the
 * operator changes a row.
 */
const { pktDate } = require('../nudges/pkt-time');

const DAY = 86400000;
const DEFAULTS = Object.freeze({
  enabled: true,
  reasons: Object.freeze(['escalate_coach', 'severe_slip', 'inactive', 'new_focus', 'no_hitl', 'low_confidence']),
  no_hitl_days: 21,
  low_confidence_below: 0.8,
  due_days: Object.freeze({ escalate_coach: 3, severe_slip: 3, inactive: 7, new_focus: 7, no_hitl: 7, low_confidence: 14, default: 7 }),
});
/**
 * Every visit.* row the migration seeds for `live-1`, key -> value (tests/teacher-development/visit-rules.test.js keeps this and the migration
 * equal). The last two are read by the leader list, not the decision: visit.routing (who sees a row when a school has both a coach and a
 * principal: 'both' | 'coach' | 'principal') and visit.leader_order (the self-schedule order: 'any_hitl' = oldest last HITL by anyone;
 * 'own' = oldest last visit by this leader).
 */
const ROW_DEFAULTS = Object.freeze({
  'visit.enabled': DEFAULTS.enabled,
  'visit.reasons': DEFAULTS.reasons,
  'visit.no_hitl_days': DEFAULTS.no_hitl_days,
  'visit.low_confidence_below': DEFAULTS.low_confidence_below,
  'visit.due_days': DEFAULTS.due_days,
  'visit.routing': 'both',
  'visit.leader_order': 'any_hitl',
});
const RULE_KEYS = Object.freeze({
  enabled: 'visit.enabled', reasons: 'visit.reasons', no_hitl_days: 'visit.no_hitl_days', low_confidence_below: 'visit.low_confidence_below', due_days: 'visit.due_days',
});

function ruleOf(C, key, fallback) {
  try { const v = C.rule(key); return v === undefined || v === null ? fallback : v; } catch (_) { return fallback; }
}

/** The visit rules of a prepared config, each row or its default. */
function visitRules(C) {
  const reasons = ruleOf(C, RULE_KEYS.reasons, DEFAULTS.reasons);
  return {
    enabled: ruleOf(C, RULE_KEYS.enabled, DEFAULTS.enabled) !== false,
    reasons: Array.isArray(reasons) ? reasons.filter((r) => typeof r === 'string') : [...DEFAULTS.reasons],
    no_hitl_days: Number(ruleOf(C, RULE_KEYS.no_hitl_days, DEFAULTS.no_hitl_days)),
    low_confidence_below: Number(ruleOf(C, RULE_KEYS.low_confidence_below, DEFAULTS.low_confidence_below)),
    due_days: { ...DEFAULTS.due_days, ...(ruleOf(C, RULE_KEYS.due_days, {}) || {}) },
  };
}

const daysBetween = (fromIso, toIso) => Math.floor((Date.parse(toIso) - Date.parse(fromIso)) / DAY);
const addDays = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);

/** Confidence of the skill that stands for her standing: the focus skill, else the best-read skill; null when nothing was read. */
function standingConfidence(state, standings) {
  const read = (standings || []).filter((s) => s && s.level !== null && s.level !== undefined);
  if (!read.length) return null;
  const focus = state && state.focus ? read.find((s) => s.skill_code === state.focus.skill) : null;
  if (focus) return Number(focus.confidence);
  return Math.max(...read.map((s) => Number(s.confidence)));
}

/**
 * @param {object} C prepared engine config (engine.prepareConfig)
 * @param {{events: object[], state: object, standings: object[], lastHitlAt: string|null, now: string}} input
 * @returns {{needs_visit: boolean, reasons: {code: string, skill_code: string|null, detail: object}[], primary: string|null, due_on: string|null}}
 */
function decideVisit(C, input) {
  const R = visitRules(C);
  const none = { needs_visit: false, reasons: [], primary: null, due_on: null };
  if (!R.enabled) return none;
  const { events = [], state, standings = [], lastHitlAt = null, now } = input;
  const found = new Map(); // code -> reason (the first one wins)
  const add = (code, skill, detail) => { if (R.reasons.includes(code) && !found.has(code)) found.set(code, { code, skill_code: skill || null, detail: detail || {} }); };

  for (const e of events) {
    const p = e.payload || {};
    if (e.event_type === 'escalate_coach') add('escalate_coach', e.skill_code, { days: p.days === undefined ? null : p.days });
    else if (e.event_type === 'regression_queued' && p.severe === true) add('severe_slip', e.skill_code, { drop_bands: p.drop_bands === undefined ? null : p.drop_bands });
    else if (e.event_type === 'inactive') add('inactive', null, { days_since_dc: p.days_since_dc === undefined ? null : p.days_since_dc });
    else if (e.event_type === 'focus_set' || e.event_type === 'focus_switched') add('new_focus', e.skill_code, {});
  }

  const sinceHitl = lastHitlAt ? daysBetween(lastHitlAt, now) : null;
  if (sinceHitl === null || sinceHitl >= R.no_hitl_days) add('no_hitl', null, { days_since_hitl: sinceHitl });

  const conf = standingConfidence(state, standings);
  if (conf !== null && conf < R.low_confidence_below) add('low_confidence', state && state.focus ? state.focus.skill : null, { confidence: conf });

  const reasons = R.reasons.filter((c) => found.has(c)).map((c) => found.get(c));
  if (!reasons.length) return none;
  const soonest = Math.min(...reasons.map((r) => Number(R.due_days[r.code] !== undefined ? R.due_days[r.code] : R.due_days.default)));
  return { needs_visit: true, reasons, primary: reasons[0].code, due_on: addDays(pktDate(new Date(now)), soonest) };
}

module.exports = { decideVisit, visitRules, DEFAULTS, ROW_DEFAULTS, RULE_KEYS };
