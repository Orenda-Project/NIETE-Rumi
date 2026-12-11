'use strict';
/**
 * The switch for "a teacher adds her own school in the registration Flow" (bd-d2bdah), read like the other app_settings
 * switches: ONE `.in()` read of two keys, 30 s cache, fail closed.
 *
 *   school_create_in_flow          JSON true → on for every new person
 *   school_create_in_flow_phones   a JSON array of phone numbers → on for those phones only (the test numbers: used to
 *                                  prove it on a live number before the main switch is turned on)
 *
 * Absent, malformed or unreadable → OFF, which is today's form exactly. Never throws.
 */
const supabase = require('../../config/supabase');
const { logToFile } = require('../../utils/logger');
const { cachedSwitch } = require('../settings/switch-cache');

const KEY = 'school_create_in_flow';
const PHONES_KEY = 'school_create_in_flow_phones';
const TTL_MS = 30 * 1000;
const OFF = Object.freeze({ on: false, phones: [] });

const digits = (p) => String(p == null ? '' : p).replace(/\D/g, '');

const cache = cachedSwitch({
  ttlMs: TTL_MS,
  off: OFF,
  read: async (now) => {
    const { data, error } = await supabase.from('app_settings').select('key, value').in('key', [KEY, PHONES_KEY]);
    if (error) throw new Error(error.message || 'app_settings read failed');
    const by = Object.fromEntries((data || []).map((r) => [r.key, r.value]));
    const list = Array.isArray(by[PHONES_KEY]) ? by[PHONES_KEY].map(digits).filter(Boolean) : [];
    return { at: now, on: by[KEY] === true, phones: list };
  },
  log: (err) => logToFile('⚠️ school create: settings lookup failed — switch off', { error: err.message }),
});

async function flags(now = Date.now()) { return cache.get(now); }

/** true when a teacher with this phone gets the add-your-school path. Never throws. */
async function enabledFor(phone, now = Date.now()) {
  try {
    const f = await flags(now);
    if (f.on) return true;
    const d = digits(phone);
    return Boolean(d) && f.phones.includes(d);
  } catch (_) { return false; }
}

module.exports = { flags, enabledFor, KEY, PHONES_KEY, _resetCache: () => cache.reset() };
