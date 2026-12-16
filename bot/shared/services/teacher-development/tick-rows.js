'use strict';
/**
 * tick-rows.js — engine events -> tde_engine_events rows (queue #489). Pure. The upsert key of that table is (config_version, teacher_id,
 * tick_date, rule_key, skill): within one night the LAST event under a key wins, so re-running a night writes the same rows.
 */
function eventRows(events, { tickDate, act, runId }) {
  const byKey = new Map();
  for (const e of events) {
    const row = {
      event_type: e.event_type, rule_key: e.rule, skill_code: e.skill_code || null, event_at: e.event_at,
      dry_run: !act, payload: e.payload, run_id: runId, tick_date: tickDate,
    };
    byKey.set(`${row.rule_key}|${row.skill_code || ''}`, row);
  }
  return [...byKey.values()];
}
module.exports = { eventRows };
