'use strict';
/**
 * Queue #498 (phase 2 of #423) — the switch for the ten-behaviour debrief judge.
 *
 *   debrief_judge_v10   true (or "true") ON for every coach; a list of coach user ids ON for those coaches only (the
 *                       convention of coach_reports_app); anything else, no row, or a read error is OFF.
 *
 * OFF is exactly today: the eight-behaviour judge. ON: NEW debriefs are judged on Rifat's ten behaviours (ur/en, not a
 * targeted debrief); nothing already judged is re-scored. Undo = set the row to false. Read like debrief_role_pass:
 * fail closed, 30 s cache.
 */
const supabase = require('../../../config/supabase');
const { logToFile } = require('../../../utils/logger');
const { cachedSwitch } = require('../../settings/switch-cache');

const SETTING = 'debrief_judge_v10';
const TTL_MS = 30 * 1000;

function isOn(value) {
  if (value === true) return true;
  return typeof value === 'string' && value.trim().toLowerCase() === 'true';
}

/** The setting's value as { all, ids }: `all` for true/"true", `ids` the coach user ids of a list. */
function parse(value) {
  if (isOn(value)) return { all: true, ids: [] };
  if (Array.isArray(value)) return { all: false, ids: value.filter((x) => typeof x === 'string').map((x) => x.toLowerCase()) };
  return { all: false, ids: [] };
}

const cache = cachedSwitch({
  ttlMs: TTL_MS,
  off: () => ({ all: false, ids: [] }),
  read: async () => {
    const { data, error } = await supabase.from('app_settings').select('key,value').eq('key', SETTING);
    if (error) throw new Error(error.message || 'app_settings read failed');
    const row = (data || []).find((r) => r && r.key === SETTING);
    return parse(row && row.value);
  },
  log: (err) => logToFile('Debrief judge v10 switch: settings lookup failed — treating as off', { error: err.message }, 'error'),
});

/** Is the ten-behaviour judge on for this coach (the debrief's observer)? @returns {Promise<boolean>} */
async function on(coachUserId, now = Date.now()) {
  const v = await cache.get(now);
  return Boolean(v.all || (coachUserId && v.ids.includes(String(coachUserId).toLowerCase())));
}

function _resetCache() { cache.reset(); }

module.exports = { SETTING, on, isOn, parse, _resetCache };
