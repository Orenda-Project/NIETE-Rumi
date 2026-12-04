'use strict';
/**
 * q377 / bd-vsel51 — the report_dispute switch: a teacher may dispute her coaching report, indicator by indicator.
 *
 *   app_settings.report_dispute, off unless set exactly:
 *     true | "true" | {"on":true} | {"on":true,"teachers":"*"}   every teacher
 *     {"on":true,"teachers":["<user id>", …]}                    a pilot: only those teachers
 *     anything else, no row, a failed read                       off: today's bytes
 *
 * Independent of ab_v10_enabled and of the A/B group (a dispute is data, and the v10 tracker never counts it).
 * Undo: delete the row, or set it false. 30 s cache. The portal requires this file for parse(), covers() and
 * fetchFrom() only, so it loads nothing of the bot's at module scope (the portal has no pino).
 */

const KEY = 'report_dispute';
const TTL_MS = 30 * 1000;
const READ_BOUND_MS = 2000;
const OFF = Object.freeze({ all: false, teachers: Object.freeze([]) });

const truthy = (v) => v === true || (typeof v === 'string' && v.trim().toLowerCase() === 'true');

/** { all, teachers } from the row's value. Pure; anything unexpected is off. */
function parse(value) {
  let v = value;
  if (typeof v === 'string') {
    const s = v.trim().toLowerCase();
    if (s === 'true') return { all: true, teachers: [] };
    try { v = JSON.parse(v); } catch (_) { return { ...OFF }; }
  }
  if (v === true) return { all: true, teachers: [] };
  if (!v || typeof v !== 'object' || Array.isArray(v)) return { ...OFF };
  if (!truthy(v.on)) return { ...OFF };
  if (v.teachers === undefined || v.teachers === '*') return { all: true, teachers: [] };
  if (!Array.isArray(v.teachers)) return { ...OFF };
  return { all: false, teachers: v.teachers.filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim()) };
}

/** Is this teacher covered by a parsed switch? Never true for a missing or non-string id. */
function covers(parsed, userId) {
  if (typeof userId !== 'string' || !userId) return false;
  if (!parsed) return false;
  return parsed.all === true || (Array.isArray(parsed.teachers) && parsed.teachers.includes(userId));
}

/** One read through the given client. Throws on a failed read (the caller decides: off). */
async function fetchFrom(db) {
  const { data, error } = await db.from('app_settings').select('key,value').eq('key', KEY);
  if (error) throw new Error(error.message || 'app_settings read failed');
  const row = (data || [])[0];
  return parse(row ? row.value : undefined);
}

let cache = null;
function botCache() {
  if (!cache) {
    const { cachedSwitch } = require('../settings/switch-cache'); // eslint-disable-line global-require
    cache = cachedSwitch({
      ttlMs: TTL_MS,
      off: () => ({ ...OFF }),
      read: () => fetchFrom(require('../../config/supabase')), // eslint-disable-line global-require
      log: (err) => {
        try { require('../../utils/logger').logToFile('report dispute switch: settings read failed — off', { error: err.message }, 'warn'); } catch (_) { /* never throws */ } // eslint-disable-line global-require
      },
    });
  }
  return cache;
}

/** The bot's view of the switch. Never throws: off on any failure, and off when the read takes over `timeoutMs`. */
async function current(now = Date.now(), { timeoutMs = READ_BOUND_MS } = {}) {
  let timer = null;
  try {
    const bound = new Promise((resolve) => { timer = setTimeout(() => resolve({ ...OFF }), timeoutMs); });
    return await Promise.race([botCache().get(now), bound]);
  } catch (_) {
    return { ...OFF };
  } finally {
    clearTimeout(timer);
  }
}

/** Is the switch on for this teacher? Never throws. */
async function onFor(userId, now = Date.now()) {
  try { return covers(await current(now), userId); } catch (_) { return false; }
}

function _resetCache() { if (cache) cache.reset(); }

module.exports = { KEY, TTL_MS, OFF, parse, covers, fetchFrom, current, onFor, _resetCache };
