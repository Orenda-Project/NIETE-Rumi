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
 *
 * Queue #491 (TDE v2 part 3): for a teacher the nightly tick ACTS for (app_settings tde_act, default off), the engine's own answer
 * is served: her tde_focus row (skill, the day it began; no skill = no focus). tde_act off or the teacher not on its list, or no
 * row written yet: the enrolment answers, exactly as before, so a dry run never changes what a teacher sees.
 */

const supabase = require('../../config/supabase');
const { logToFile } = require('../../utils/logger');
const { cachedSwitch } = require('../settings/switch-cache');
const v6 = require('../coaching/frameworks/fico17-v6');
const { TTL_MS, DEFAULT_VERSION, norm, dayOf } = require('./focus-parse');
const { ACT_KEY, parseAct } = require('./tde-act');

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
    const [enrolments, map, actRows] = await Promise.all([
      rows('tde_enrolments', (q) => q.eq('config_version', version).eq('is_active', true)),
      rows('tde_indicator_skill_map', (q) => q.eq('config_version', version).eq('rubric', RUBRIC)),
      rows('app_settings', (q) => q.eq('key', ACT_KEY)),
    ]);
    const act = parseAct((actRows.find((r) => r && r.key === ACT_KEY) || {}).value);
    const engineFocus = new Map(); // users.id (lowercase) → { skill (or null), since }, only for a teacher the tick acts for
    if (act.on) {
      for (const f of await rows('tde_focus', (q) => q.eq('config_version', version))) {
        if (f && f.teacher_id && f.config_version === version && act.actsFor(f.teacher_id)) engineFocus.set(norm(String(f.teacher_id)), { skill: f.skill_code || null, since: dayOf(f.since) });
      }
    }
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
    return { on: true, version, teachers, indicators, engineFocus };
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
  const mine = resolve(state, userId);
  if (!mine) return undefined;
  if (mine.skill === null) return null; // the engine decided: no focus
  return focusOf(state, mine, userId);
}

/** Who answers for her: the engine's tde_focus row when the tick acts for her and has written one, else her enrolment. */
function resolve(state, userId) {
  const key = norm(String(userId));
  const enrolled = state.teachers.get(key);
  if (!enrolled) return undefined;
  const fromEngine = state.engineFocus && state.engineFocus.get(key);
  if (fromEngine) return { skill: fromEngine.skill, since: fromEngine.since, source: 'tde_focus' };
  return { skill: enrolled.skill, since: enrolled.since, source: 'enrolment' };
}

function focusOf(state, mine, userId) {
  const set = state.indicators.get(mine.skill) || new Set();
  const refuse = (reason) => {
    logToFile('tde_focus_refused', { ...(userId ? { teacher_id: userId } : {}), skill_code: mine.skill, config_version: state.version, reason, indicators: [...set] }, 'warn');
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
 * The SKILL behind a teacher's focus ({skill, since, source: 'tde_focus'|'enrolment', version}), or undefined when she is not TDE's
 * (or TDE is off). Queue #491: the debrief context pack and the visit-focus pin need the skill, not its indicator. It decides
 * nothing about whether she has a usable focus: that is lookup()'s answer. skill null = the engine says no focus.
 */
async function skillFor(userId) {
  const state = await cache.get();
  if (!state || state.failed) throw new Error('tde gate: lookup failed');
  if (!state.on) return undefined;
  const mine = resolve(state, userId);
  return mine ? { ...mine, version: state.version } : undefined;
}

/**
 * The focus object for a given SKILL (the pin: a visit's own focus, which the engine may have moved on from since), or null when
 * the skill has no single DC indicator. Same refusal rules as lookup().
 */
async function focusForSkill(skill, since) {
  const state = await cache.get();
  if (!state || state.failed || !state.on || !skill) return null;
  return focusOf(state, { skill, since: dayOf(since) });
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

module.exports = { LIVE_KEY, DEFAULT_CONFIG_VERSION, liveVersion, lookup, skillFor, focusForSkill, enrolmentFor, _cache: cache };
