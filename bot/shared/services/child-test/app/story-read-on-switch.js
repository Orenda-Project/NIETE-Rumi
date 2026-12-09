'use strict';
/**
 * The story's read-on (app_settings `sa_r29_story_read_on`, default OFF), as Results reads it (sa-api.service.js). The
 * phone reads the same row through the engine route (dashboard/routes/sa-battery-switches.js readOnSeconds): the story
 * keeps its one-minute mark for fluency and the child may read on after it, unrecorded, up to the row's total. ON,
 * Results adds the standard EGRA comprehension score (the questions about the text read in the first minute,
 * sa/egra-comp.js) beside today's all-questions score, computed on read. OFF, every path is as before.
 *
 *   valueOf(v) ON for JSON true (the default total) or a whole number of seconds 61-600, the totals the phone takes
 *   on()       30 s cache, fails closed (no row, any other value or a read error is off)
 */
const supabase = () => require('../../../config/supabase'); // eslint-disable-line global-require
const Snap = require('../../settings/settings-snapshot');
const { logToFile } = require('../../../utils/logger');

const KEY = 'sa_r29_story_read_on';
const TTL_MS = 30 * 1000;
let cache = null;

/** true, or a whole number of seconds 61-600, is on. */
const valueOf = (v) => v === true || (Number.isInteger(v) && v >= 61 && v <= 600);

async function on(at = Date.now(), client = null) {
  if (cache && at - cache.at < TTL_MS) return cache.on;
  try {
    const { data, error } = await Snap.rows([KEY], () => (client || supabase()).from('app_settings').select('key, value').eq('key', KEY));
    if (error) throw new Error(error.message || 'app_settings read failed');
    cache = { at, on: (data || []).some((r) => r && r.key === KEY && valueOf(r.value)) };
    return cache.on;
  } catch (err) {
    logToFile('⚠️ sa r29 story read-on: settings lookup failed — off', { error: err.message });
    return false;
  }
}

/** The switch as a handler sees it: a test's `storyReadOn`, else the setting (read with the caller's client, if any). */
async function enabled(deps = {}) {
  if (deps.storyReadOn !== undefined) return valueOf(typeof deps.storyReadOn === 'function' ? await deps.storyReadOn() : deps.storyReadOn);
  return on(Date.now(), deps.supabase || null);
}

module.exports = { KEY, on, enabled, valueOf };
