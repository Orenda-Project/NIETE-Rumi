'use strict';
/**
 * tde-tick-defaults.js — the rule rows the TDE tick adds to the live config version (queue #489). The migration
 * scripts/migrations/2026-12-16-tde-tick.sql seeds exactly these into tde_engine_rules for `live-1`, and
 * tests/teacher-development/tick-backfill.test.js fails if the two ever differ. Used by the backfill to run the engine on a snapshot with the
 * same rules production has. Every number is a PROPOSAL: the operator changes a row, never this file.
 */
const LIVE_RULES = Object.freeze({
  'tick.time_pkt': '03:00',
  'ingest.history_since': '2026-10-06',
  'ingest.lookback_days': 14,
  'inactivity.days_without_dc': 7,
  'inactivity.repeat_after_days': 7,
  'nudge.after_days_without_rise': 14,
  'maintenance.enabled': true,
  'maintenance.slip_hold_reports': 2,
  'regression.min_skills_between': 2,
  'regression.severe_drop_bands': 2,
  'regression.severe_skips_spacing': true,
  'coach_window.enabled': true,
  'coach_window.reports': 2,
  'coach_window.days': 21,
  'coach_window.rest_skills_between': 2,
  'recalibration.grace_reports': 2,
  'recalibration.skill_map': {},
});

/** A config (config_v1.json shape) with the live rows added on top of its own rules. */
function withLiveRules(config) {
  const have = new Set(config.engine_rules.map((r) => r.rule_key));
  return { ...config, engine_rules: config.engine_rules.concat(Object.entries(LIVE_RULES).filter(([k]) => !have.has(k)).map(([rule_key, value]) => ({ rule_key, value }))) };
}

module.exports = { LIVE_RULES, withLiveRules };
