'use strict';
/**
 * bd-jphyet (queue #474), reworked for queue #472 — "Working on <Skill> since <Date>": the focus line of the pre-visit brief
 * (the operator, 11 and 16 Dec: "this teacher has been working on <Skill Name> since Date ... fetched from the Skill Engine";
 * "every focus surface reads TDE enrolment first (name + since), sd_focus only if not enrolled").
 *
 * The SAME order focusFor() uses for the report, the HITL end report, the debrief opener and the voice note:
 *
 *   1. TDE first. tde-gate.lookup(): an enrolled teacher on a live config whose skill maps to ONE Digital Coach indicator.
 *        skill   her enrolment's skill code → tde_skills.name_en / name_ur, in the enrolment's own config version
 *        since   the enrolment day (the SAME day those surfaces say: focus.since, source 'tde')
 *      An enrolled teacher whose skill the gate refuses (none or several indicators) has NO line, and never falls to sd_focus.
 *   2. Only a teacher who is NOT TDE's (not enrolled, or tde_live off) takes the #474 path, unchanged: the sd_focus row →
 *      the indicator's skill in the active config version, since = the entry's own date, else the day the row was created.
 *
 * Without step 1 the brief said "C-skill since 9 Dec" (the sd_focus row) for a teacher TDE has on D5/S1 since 11 Dec.
 * The returned `indicator` is the hook for pinning the brief's moves to the focus skill (not done here). Fails closed: any
 * problem = null = the ordinary brief.
 */
const gate = require('../teacher-development/tde-gate');
const { KEY, parseFocusMap, norm } = require('../teacher-development/focus-parse');

async function first(query) {
  const { data, error } = await query;
  if (error) throw new Error(error.message || 'read failed');
  return (data || [])[0] || null;
}

async function skillName(db, version, code) {
  const s = await first(db.from('tde_skills').select('code,name_en,name_ur').eq('config_version', version).eq('code', code).limit(1));
  return s ? { en: s.name_en || null, ur: s.name_ur || null } : null;
}

/** #474's path for a teacher who is not TDE's: the sd_focus row (user keys only) → the active config version's skill for her indicator. */
async function readSdFocusBrief(db, teacherId) {
  const row = await first(db.from('app_settings').select('key,value,created_at').eq('key', KEY).limit(1));
  if (!row) return null;
  const entry = parseFocusMap(row.value, { rowDate: row.created_at }).get(norm(String(teacherId)));
  if (!entry) return null;
  const ownSince = entry.since || null;

  // The active config version: every other tde_ row is read inside it (a skill code means nothing across versions).
  const active = await first(db.from('tde_config_versions').select('version').eq('active', true).limit(1));
  if (!active || !active.version) return null;
  const version = active.version;

  const live = await first(db.from('tde_focus').select('skill_code,since,config_version').eq('config_version', version).eq('teacher_id', teacherId).not('skill_code', 'is', null).order('updated_at', { ascending: false }).limit(1));
  if (live && live.skill_code) {
    const n = await skillName(db, version, live.skill_code);
    if (n && n.en) return { skillName: n.en, skillNameUr: n.ur, since: live.since || ownSince, source: 'engine', indicator: entry.indicator };
  }

  const map = await first(db.from('tde_indicator_skill_map').select('skill_code').eq('config_version', version).eq('rubric', 'fico_v6').eq('indicator', entry.indicator).limit(1));
  if (!map) return null;
  const n = await skillName(db, version, map.skill_code);
  if (!n || !n.en) return null;
  return { skillName: n.en, skillNameUr: n.ur, since: ownSince, source: 'sd_focus_row', indicator: entry.indicator };
}

/**
 * @param {object} db         a supabase client (the skill-name reads; injected so a test needs no network)
 * @param {string} teacherId  users.id of the teacher
 * @returns {Promise<null | {skillName, skillNameUr, since, source, indicator}>}  source: 'tde' | 'engine' | 'sd_focus_row'
 */
async function readBriefFocus(db, teacherId) {
  try {
    if (!db || !teacherId) return null;
    const focus = await gate.lookup(teacherId); // undefined: not TDE's · null: refused · object: the focus
    if (focus === undefined) return readSdFocusBrief(db, teacherId);
    if (!focus) return null;
    const mine = await gate.enrolmentFor(teacherId);
    if (!mine) return null;
    const n = await skillName(db, mine.version, mine.skill);
    if (!n || !n.en) return null;
    return { skillName: n.en, skillNameUr: n.ur, since: focus.since || null, source: 'tde', indicator: focus.indicator };
  } catch (_) {
    return null;
  }
}

module.exports = { readBriefFocus };
