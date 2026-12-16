'use strict';
/**
 * bd-jphyet (queue #474), reworked for queue #472 — "Working on <Skill> since <Date>": the focus line of the pre-visit brief
 * for a teacher the Teacher Development Engine has a focus for (the operator, 11 and 16 Dec: "this teacher has been working on
 * <Skill Name> since Date ... fetched from the Skill Engine"; "read focusFor (TDE), never the sd_focus fallback").
 *
 *   who     tde-gate.lookup(): the gate focusFor() is built on. An enrolled teacher on a live config whose skill maps to ONE
 *           Digital Coach indicator. The sd_focus row is never read here: a teacher on sd_focus who is not enrolled has no line.
 *   skill   her enrolment's skill code → tde_skills.name_en / name_ur, in the enrolment's own config version
 *   since   the enrolment day (the SAME day the focused report and the targeted debrief notes say: focus.since, source 'tde')
 *
 * The returned `indicator` is the hook for pinning the brief's moves to the focus skill (not done here). Fails closed: any problem
 * (TDE off, not enrolled, a refused skill, no skill name, a failed read) = null = the ordinary brief.
 */
const gate = require('../teacher-development/tde-gate');

async function skillName(db, version, code) {
  const { data, error } = await db.from('tde_skills').select('code,name_en,name_ur').eq('config_version', version).eq('code', code).limit(1);
  if (error) throw new Error(error.message || 'read failed');
  const s = (data || [])[0];
  return s ? { en: s.name_en || null, ur: s.name_ur || null } : null;
}

/**
 * @param {object} db         a supabase client (the skill-name read; injected so a test needs no network)
 * @param {string} teacherId  users.id of the teacher
 * @returns {Promise<null | {skillName, skillNameUr, since, source, indicator}>}
 */
async function readBriefFocus(db, teacherId) {
  try {
    if (!db || !teacherId) return null;
    const focus = await gate.lookup(teacherId); // undefined: not TDE's · null: refused · object: the focus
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
