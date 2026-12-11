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

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
/** 'YYYY-MM-DD' for a real calendar day in an ISO date or timestamp string, else null. */
function dayOf(v) {
  const m = DAY.exec(typeof v === 'string' ? v.trim().slice(0, 10) : '');
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]) ? m[0] : null;
}

/**
 * Pure: the stored row as Map<users.id, {indicator, reportVersion, debriefVersion[, since, sinceSource]}>. Anything
 * malformed is skipped. `since` (operator 11 Dec: the debrief notes say "working on <skill> since <date>") is the entry's own
 * "since" (YYYY-MM-DD; sinceSource 'entry'), else the day the row was created (opts.rowDate, sinceSource 'row_created').
 * The skill engine's own start date (tde_focus, bd-epxj54) is not live in production (a dry-run replay only), so it is not used.
 */
function parseFocusMap(value, opts = {}) {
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
    const own = dayOf(entry.since);
    const rowDay = dayOf(opts.rowDate);
    const since = own ? { since: own, sinceSource: 'entry' } : rowDay ? { since: rowDay, sinceSource: 'row_created' } : {};
    out.set(id, {
      indicator,
      reportVersion: REPORT_VERSIONS.includes(report) ? report : DEFAULT_VERSION,
      debriefVersion: DEBRIEF_VERSIONS.includes(debrief) ? debrief : DEFAULT_VERSION,
      ...since,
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

module.exports = { dayOf, isCoachVisit, isDcRecording, KEY, TTL_MS, DEFAULT_INDICATOR, REPORT_VERSIONS, DEBRIEF_VERSIONS, DEFAULT_VERSION, norm, parseFocusMap };
