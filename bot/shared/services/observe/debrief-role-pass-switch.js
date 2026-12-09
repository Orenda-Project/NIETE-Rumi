'use strict';
/**
 * bd-k10vyi (queue #423) — the switch for the debrief role pass.
 *
 *   debrief_role_pass   true (or "true") ON; anything else, no row, or a read error is OFF.
 *
 * OFF is exactly today: the coach/teacher labels come from the word-count rule (speaker-roles.js).
 * ON: a small-model pass names the coach from what is said, for NEW debriefs only (no backfill).
 * Undo = set the row to false. Read the way the other settings switches are: fail closed, 30 s cache.
 */
const supabase = require('../../config/supabase');
const { logToFile } = require('../../utils/logger');
const { cachedSwitch } = require('../settings/switch-cache');

const KEY = 'debrief_role_pass';
const TTL_MS = 30 * 1000;

function isOn(value) {
  if (value === true) return true;
  return typeof value === 'string' && value.trim().toLowerCase() === 'true';
}

const cache = cachedSwitch({
  ttlMs: TTL_MS,
  off: false,
  read: async () => {
    const { data, error } = await supabase.from('app_settings').select('key,value').eq('key', KEY);
    if (error) throw new Error(error.message || 'app_settings read failed');
    return (data || []).some((r) => r && r.key === KEY && isOn(r.value));
  },
  log: (err) => logToFile('Debrief role pass switch: settings lookup failed — treating as off', { error: err.message }, 'error'),
});

/** @returns {Promise<boolean>} */
async function on(now = Date.now()) {
  return cache.get(now);
}

function _resetCache() { cache.reset(); }

module.exports = { KEY, on, isOn, _resetCache };
