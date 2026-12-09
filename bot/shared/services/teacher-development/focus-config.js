'use strict';
/**
 * Queue #444 (bd-edo026) — the per-teacher SKILL FOCUS of the Skills Development experiment, as config.
 *
 * One app_settings row, `sd_focus`: a map of "user:<users.id>" to the focus that teacher is on.
 *
 *   {"user:<uuid>": {"indicator":"C1","report":"v1","debrief":"v1"}}
 *   {"user:<uuid>": true}                the default focus: Quality Questioning (C1), the v1 report and debrief
 *
 * - `indicator`  a Digital Coach FICO17 v6 code (the 11 the DC scores: C1 C2 C4 C6 C8 D1 D5 F1-F4). Quality Questioning
 *                is C1. Switching the experiment's skill later is an UPDATE of this row, not a deploy.
 * - `report`     which focused DC report design (focus-report/versions.js); `debrief` which targeted debrief prompt
 *                (observe/focus-debrief/versions.js). Unknown version → v1.
 *
 * ONLY "user:" keys count. "*", a region, an organisation or a role key puts nobody on a focus: the focused report and
 * debrief are for named accounts, so no wildcard can ever put the live prompts of everyone else behind this switch.
 * Read the way fico_dc_rubric is read: fail closed (any problem = no focus = the normal report), 30 s cache, a failed
 * read kept 30 s too (settings/switch-cache).
 */

const supabase = require('../../config/supabase');
const { logToFile } = require('../../utils/logger');
const { cachedSwitch } = require('../settings/switch-cache');
const v6 = require('../coaching/frameworks/fico17-v6');

const KEY = 'sd_focus';
const TTL_MS = 30 * 1000;
const DEFAULT_INDICATOR = 'C1'; // Quality Questioning: "Quality of Questions Asked by the Teacher"
const REPORT_VERSIONS = ['v1'];
const DEBRIEF_VERSIONS = ['v1'];
const DEFAULT_VERSION = 'v1';

function parse(v) {
  if (typeof v !== 'string') return v;
  try { return JSON.parse(v); } catch (_) { return v; }
}

const norm = (s) => (typeof s === 'string' ? s.trim().toLowerCase() : '');

/** Pure: the stored row as Map<users.id, {indicator, reportVersion, debriefVersion}>. Anything malformed is skipped. */
function parseFocusMap(value) {
  const out = new Map();
  const v = parse(value);
  if (!v || typeof v !== 'object' || Array.isArray(v)) return out;
  for (const [rawKey, rawEntry] of Object.entries(v)) {
    const key = norm(rawKey);
    if (!key.startsWith('user:')) continue;
    const id = key.slice('user:'.length).trim();
    if (!id) continue;
    let entry = null;
    if (rawEntry === true || norm(rawEntry) === 'true') entry = {};
    else if (rawEntry && typeof rawEntry === 'object' && !Array.isArray(rawEntry)) entry = rawEntry;
    if (!entry) continue;
    const indicator = entry.indicator === undefined ? DEFAULT_INDICATOR : String(entry.indicator).trim().toUpperCase();
    if (!v6.DC_CODES.includes(indicator)) continue;
    const report = norm(entry.report);
    const debrief = norm(entry.debrief);
    out.set(id, {
      indicator,
      reportVersion: REPORT_VERSIONS.includes(report) ? report : DEFAULT_VERSION,
      debriefVersion: DEBRIEF_VERSIONS.includes(debrief) ? debrief : DEFAULT_VERSION,
    });
  }
  return out;
}

const cache = cachedSwitch({
  ttlMs: TTL_MS,
  off: () => new Map(),
  read: async () => {
    const { data, error } = await supabase.from('app_settings').select('key,value').eq('key', KEY);
    if (error) throw new Error(error.message || 'app_settings read failed');
    const row = (data || []).find((r) => r && r.key === KEY);
    return parseFocusMap(row ? row.value : null);
  },
  log: (err) => logToFile('sd focus switch: settings lookup failed — treating as no focus', { error: err.message }, 'error'),
});

/** The focus a teacher is on ({indicator, reportVersion, debriefVersion}), or null: no row, not on it, or any failure. */
async function focusFor(userId) {
  if (!userId) return null;
  try {
    const map = await cache.get();
    return (map && map.get(norm(String(userId)))) || null;
  } catch (_) {
    return null;
  }
}

/**
 * The focus for ONE Digital Coach recording. Only a teacher's own FICO17 v6 recording of the 11 (indicator_set
 * 'dc11', no /observe2 record) can carry a focused report: V3 and every coach visit are never focused.
 */
async function focusForAnalysis(userId, analysis) {
  if (!analysis || analysis.indicator_set !== 'dc11' || analysis.observe2) return null;
  return focusFor(userId);
}

module.exports = {
  KEY, DEFAULT_INDICATOR, REPORT_VERSIONS, DEBRIEF_VERSIONS, parseFocusMap, focusFor, focusForAnalysis,
  _cache: cache,
};
