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

module.exports = { KEY, TTL_MS, DEFAULT_INDICATOR, REPORT_VERSIONS, DEBRIEF_VERSIONS, DEFAULT_VERSION, norm, parseFocusMap };
