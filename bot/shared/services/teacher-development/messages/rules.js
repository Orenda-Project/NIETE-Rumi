'use strict';
/**
 * rules.js — the tde_messages switch and the message rules (queue #492, TDE v2 part 4).
 *
 * THE SWITCH: app_settings `tde_messages`, default OFF.
 *   {"mode": "off"}                                        nothing is read, planned or sent
 *   {"mode": "dry", "teachers": [users.id, ...]}           plans and composes, writes one `tde_messages.dry` log line per message,
 *                                                          writes NO ledger row, sends NOTHING; also reads events marked dry
 *   {"mode": "send", "teachers": [...], "templates": [...]} real: only the listed teachers, only real (acted) events, only a template named
 *                                                          in `templates` (the ones Meta has approved). No "teachers" key (or []) = NOBODY.
 * Anything else (a bad value, a read error) is off. This is stricter than tde_act, where no "teachers" key means everyone.
 *
 * THE RULES: tde_engine_rules rows of the live config version, never constants. DEFAULTS below are what the migration
 * scripts/migrations/2026-12-16-tde-messages.sql seeds (tests/teacher-development/tde-messages-migration.test.js fails if they differ).
 * Every number is a PROPOSAL for the operator to change by UPDATE.
 */
const MODES = ['off', 'dry', 'send'];
const parse = (v) => { if (typeof v !== 'string') return v; try { return JSON.parse(v); } catch (_) { return v; } };
const norm = (id) => String(id || '').trim().toLowerCase();

/** { mode, teachers:Set, approved:string[], has(id) } from the app_settings value; off unless it is clearly otherwise. */
function parseSettings(value) {
  const v = parse(value);
  const off = { mode: 'off', teachers: new Set(), approved: [], has: () => false };
  if (!v || typeof v !== 'object' || Array.isArray(v) || !MODES.includes(v.mode) || v.mode === 'off') return off;
  const teachers = new Set((Array.isArray(v.teachers) ? v.teachers : []).map(norm).filter(Boolean));
  const approved = (Array.isArray(v.templates) ? v.templates : []).filter((n) => typeof n === 'string' && n.trim());
  return { mode: v.mode, teachers, approved, has: (id) => teachers.has(norm(id)) };
}

const DEFAULTS = Object.freeze({
  'messages.focus_start.enabled': true,
  'messages.focus_close.enabled': true,
  'messages.week_end.enabled': true,
  'messages.week_end.weekday': 6, // 0 Sunday .. 6 Saturday: the same Saturday as the weekly usage report
  'messages.week_end.skip_quiet_week': true,
  'messages.week_end.with_usage_report': 'send', // 'send' = one Saturday slot, both messages; 'skip' = no week-end message to a teacher who got the usage report that day
  'messages.window.first_hour': 9, // PKT, same morning start as the weekly usage report
  'messages.window.last_hour': 20,
  'messages.weekly_cap': 2, // at most this many asks + TDE messages in a rolling 7 days
  'messages.cap_counts_kinds': ['coaching_after_lp', 'lp_quiz_offer'], // teacher_nudges kinds that count toward the cap
  'messages.expire_after_days': 3, // a focus message that could not go (window, cap) for this long is dropped
});

/** Journey text per skill: messages.journey.<code lowercased> = {"en": "...", "ur": "..."}; no row = the start message is skipped. */
const journeyKey = (skillCode) => `messages.journey.${String(skillCode || '').toLowerCase()}`;

function resolveRules(rows) {
  const out = { ...DEFAULTS };
  const journeys = {};
  for (const r of rows || []) {
    if (!r || typeof r.rule_key !== 'string') continue;
    if (r.rule_key.startsWith('messages.journey.')) journeys[r.rule_key] = parse(r.rule_value);
    else if (Object.prototype.hasOwnProperty.call(DEFAULTS, r.rule_key)) out[r.rule_key] = parse(r.rule_value);
  }
  return { get: (k) => out[k], journey: (code) => journeys[journeyKey(code)] || null, all: out };
}

module.exports = { MODES, DEFAULTS, parseSettings, resolveRules, journeyKey };
