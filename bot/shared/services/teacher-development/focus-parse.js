'use strict';
/**
 * Queue #444 (bd-edo026) — the PURE half of the skill-focus config: the app_settings key, the versions, and how the stored
 * row is read. No database, no logger: the portal service loads this (it cannot load the bot's supabase config), and
 * focus-config.js re-exports it, so the bot and the portal read one row one way. See focus-config.js for the row's shape.
 */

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

/**
 * A COACH visit (HITL) scored on FICO17 v6, in either shape: /observe (the coach's review of the DC's read: no
 * indicator_set, analysis.fico17_v6_review, rows carrying the coach's final levels and the text the coach submitted) or
 * /observe2 (analysis.observe2 with rubric fico17_v6 and the coach's final_levels). Pure; v5 visits and FDE visits are not.
 */
function isCoachVisit(analysis) {
  if (!analysis || typeof analysis !== 'object') return false;
  if (analysis.observe2) return analysis.observe2.rubric === v6.RUBRIC_KEY;
  return Boolean(analysis.fico17_v6_review) && analysis.framework === v6.RUBRIC_KEY;
}

/** A teacher's own FICO17 v6 recording of the 11 (indicator_set 'dc11', no /observe2 record): the DC report's analysis. */
function isDcRecording(analysis) {
  return Boolean(analysis) && analysis.indicator_set === 'dc11' && !analysis.observe2;
}

module.exports = { isCoachVisit, isDcRecording, KEY, TTL_MS, DEFAULT_INDICATOR, REPORT_VERSIONS, DEBRIEF_VERSIONS, DEFAULT_VERSION, norm, parseFocusMap };
