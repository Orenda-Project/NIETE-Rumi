'use strict';
/**
 * Queue #382 (bd-epxj54.5) — the Teacher Development Engine (TDE) gate behind focusFor().
 *
 * For a teacher who is ENROLLED in TDE, TDE (not the hand-set sd_focus row) says what the focus is:
 *
 *   app_settings tde_live  {"on": true, "config_version": "live-1"}      the kill switch (absent / not on = TDE is off)
 *   tde_enrolments          teacher_id → skill_code, since (enrolment day), is_active, per config_version
 *   tde_indicator_skill_map  fico_v6 indicator → skill, per config_version
 *
 *   enrolled teacher → her skill → that skill's fico_v6 indicators → EXACTLY ONE, and one of the 11 the Digital Coach
 *   scores → {indicator, since: the enrolment day, sinceSource: 'tde'}, report and debrief v1 (the existing
 *   sd_focus_*_v1 prompts, unchanged).
 *
 * Zero or several indicators → NO focus (the normal report) and a `tde_focus_refused` log line: the focus prompts are
 * single-indicator, so a multi-indicator skill is not served yet. A teacher who is not enrolled, and every teacher while
 * tde_live is off, is not TDE's: lookup() answers undefined and focusFor() takes today's sd_focus path untouched. A failed
 * TDE read throws (focusFor turns it into null: fail closed). One cached read (30 s, like sd_focus), so the kill switch
 * acts within 30 s. TDE tables are read ONLY while tde_live is on.
 */

const supabase = require('../../config/supabase');
const { logToFile } = require('../../utils/logger');
const { cachedSwitch } = require('../settings/switch-cache');
const v6 = require('../coaching/frameworks/fico17-v6');
const { TTL_MS, DEFAULT_VERSION, norm, dayOf } = require('./focus-parse');

const LIVE_KEY = 'tde_live';
const DEFAULT_CONFIG_VERSION = 'live-1';
const RUBRIC = 'fico_v6';
const FAILED = Object.freeze({ failed: true });
const OFF = Object.freeze({ on: false });

function parse(v) {
  if (typeof v !== 'string') return v;
  try { return JSON.parse(v); } catch (_) { return v; }
}

/** Pure: the tde_live row's value → the config version TDE is live on, or null (off). Only `"on": true` turns it on. */
function liveVersion(value) {
  const v = parse(value);
  if (!v || typeof v !== 'object' || Array.isArray(v) || v.on !== true) return null;
  const cv = typeof v.config_version === 'string' ? v.config_version.trim() : '';
  return cv || DEFAULT_CONFIG_VERSION;
}

async function rows(table, build) {
  const { data, error } = await build(supabase.from(table).select('*'));
  if (error) throw new Error(`${table} read failed: ${error.message || 'error'}`);
  return data || [];
}

const cache = cachedSwitch({
  ttlMs: TTL_MS,
  off: () => FAILED,
  read: async () => {
    const live = await rows('app_settings', (q) => q.eq('key', LIVE_KEY));
    const row = live.find((r) => r && r.key === LIVE_KEY);
    const version = liveVersion(row ? row.value : null);
    if (!version) return OFF;
    const [enrolments, map] = await Promise.all([
      rows('tde_enrolments', (q) => q.eq('config_version', version).eq('is_active', true)),
      rows('tde_indicator_skill_map', (q) => q.eq('config_version', version).eq('rubric', RUBRIC)),
    ]);
    const indicators = new Map(); // skill_code → Set of fico_v6 indicator codes
    for (const m of map) {
      if (!m || !m.skill_code) continue;
      const set = indicators.get(m.skill_code) || new Set();
      set.add(String(m.indicator || '').trim().toUpperCase());
      indicators.set(m.skill_code, set);
    }
    const teachers = new Map(); // users.id (lowercase) → { skill, since }
    for (const e of enrolments) {
      if (!e || !e.teacher_id || e.is_active === false || e.config_version !== version) continue;
      teachers.set(norm(String(e.teacher_id)), { skill: e.skill_code, since: dayOf(e.since) });
    }
    return { on: true, version, teachers, indicators };
  },
  log: (err) => logToFile('tde gate: TDE lookup failed — treating as no focus', { error: err.message }, 'error'),
});

/**
 * TDE's answer for one teacher: undefined = not TDE's (off, or not enrolled: the caller takes the sd_focus path);
 * null = TDE decides there is no focus (refused); an object = the focus. Throws when TDE is on and could not be read.
 */
async function lookup(userId) {
  const state = await cache.get();
  if (!state || state.failed) throw new Error('tde gate: lookup failed');
  if (!state.on) return undefined;
  const mine = state.teachers.get(norm(String(userId)));
  if (!mine) return undefined;

  const set = state.indicators.get(mine.skill) || new Set();
  const refuse = (reason) => {
    logToFile('tde_focus_refused', { teacher_id: userId, skill_code: mine.skill, config_version: state.version, reason, indicators: [...set] }, 'warn');
    return null;
  };
  if (set.size === 0) return refuse('no_indicator');
  if (set.size > 1) return refuse('multi_indicator');
  const indicator = [...set][0];
  if (!v6.DC_CODES.includes(indicator)) return refuse('not_a_dc_indicator');
  return {
    indicator,
    reportVersion: DEFAULT_VERSION,
    debriefVersion: DEFAULT_VERSION,
    ...(mine.since ? { since: mine.since, sinceSource: 'tde' } : {}),
  };
}

/**
 * The enrolment behind a focus, for a caller that needs the skill's NAME (the pre-visit brief, queue #472): { skill, version, since }
 * from the SAME cached read lookup() uses, or undefined when TDE is off or she is not enrolled. It decides nothing: whether she
 * has a focus at all is lookup()'s answer (one indicator, a DC one); call that first.
 */
async function enrolmentFor(userId) {
  const state = await cache.get();
  if (!state || state.failed) throw new Error('tde gate: lookup failed');
  if (!state.on) return undefined;
  const mine = state.teachers.get(norm(String(userId)));
  return mine ? { skill: mine.skill, version: state.version, since: mine.since || null } : undefined;
}

module.exports = { LIVE_KEY, DEFAULT_CONFIG_VERSION, liveVersion, lookup, enrolmentFor, _cache: cache };
