'use strict';
/**
 * Queue #498 (phase 2 of #423) — the switch for the ten-behaviour debrief judge.
 *
 *   debrief_judge_v10   true (or "true") ON; anything else, no row, or a read error is OFF.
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

const cache = cachedSwitch({
  ttlMs: TTL_MS,
  off: false,
  read: async () => {
    const { data, error } = await supabase.from('app_settings').select('key,value').eq('key', SETTING);
    if (error) throw new Error(error.message || 'app_settings read failed');
    return (data || []).some((r) => r && r.key === SETTING && isOn(r.value));
  },
  log: (err) => logToFile('Debrief judge v10 switch: settings lookup failed — treating as off', { error: err.message }, 'error'),
});

/** @returns {Promise<boolean>} */
async function on(now = Date.now()) {
  return cache.get(now);
}

function _resetCache() { cache.reset(); }

module.exports = { SETTING, on, isOn, _resetCache };
