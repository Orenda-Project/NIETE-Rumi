'use strict';
/**
 * bd-jphyet (queue #474) — "Working on <Skill> since <Date>": the first line of the pre-visit brief for a teacher on the
 * Skills Development focus (the operator, 11 Dec: "this teacher has been working on <Skill Name> since Date ... fetched
 * from the Skill Engine"). FOCUS PATH ONLY: a teacher who is not named in the `sd_focus` row gets null, and nothing
 * else is read for her.
 *
 *   skill   tde_focus (the Skill Engine's current focus for the teacher) → tde_skills.name_en; with no engine row, the
 *           sd_focus indicator → tde_indicator_skill_map (fico_v6) → tde_skills.name_en
 *   since   tde_focus.since; else the sd_focus entry's own `since`; else the day the sd_focus row was created: the SAME
 *           date the targeted debrief notes say (focus-parse sinceSource 'entry' | 'row_created'), the honest fallback while
 *           the engine is a dry run and tde_focus is empty on production
 *   source  'engine' | 'sd_focus_row', returned so the caller can say which
 *
 * The returned `indicator` is the hook for #472 (pin the brief's moves to the focus skill for sd_focus teachers). Nothing
 * here changes a move: this module only names the skill and the date. Fails closed: any problem = null = no focus line.
 */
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

/**
 * @param {object} db         a supabase client (injected so a test needs no network)
 * @param {string} teacherId  users.id of the teacher
 * @returns {Promise<null | {skillName, skillNameUr, since, source, indicator}>}
 */
async function readBriefFocus(db, teacherId) {
  try {
    if (!db || !teacherId) return null;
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
  } catch (_) {
    return null;
  }
}

module.exports = { readBriefFocus };
