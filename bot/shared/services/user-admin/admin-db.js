'use strict';
/**
 * User management, shared parts: who is an admin, which school an id means, and the /observe writers' `db` port as an
 * admin needs it. An admin has no schools of their own, so `myschool` answers with the school already looked up here.
 * Nothing under services/observe changes. Design: docs/features/user-management.md
 */
const { runAsActor } = require('../../utils/actor-context');
const { logToFile } = require('../../utils/logger');

const VIA = 'admin_portal';
const SCHOOL_COLS = 'id, name, emis, region, district, is_active, is_probable_test, merged_into_id';
const USER_COLS = 'id, name, phone_number, role, school_id, region, organization, teacher_level, teacher_level_updated_at, is_test_user, deleted_at';

const db = () => require('../../config/supabase');
const no = (reason, extra) => ({ ok: false, reason, ...extra });

/** The rows, or a throw: a read that failed is never "nobody there". */
async function rows(q) {
  const { data, error } = await q;
  if (error) { const e = new Error(error.message || 'database refused'); e.code = error.code; throw e; }
  return data || [];
}
const one = async (q) => (await rows(q.limit(1)))[0] || null;

/** Runs fn only for a live admin, attributed to them in the row history; anyone else gets not_admin. */
async function asAdmin(actorUserId, fn) {
  if (!actorUserId) return no('not_admin');
  const actor = await one(db().from('users').select('id, role, deleted_at').eq('id', actorUserId));
  if (!actor || actor.role !== 'admin' || actor.deleted_at) return no('not_admin');
  return runAsActor(actorUserId, fn);
}

/**
 * Accounts User management never touches: admins, name-only accounts and the dashboard (analytics) accounts listed in
 * app_settings.portal_analytics_only, which otherwise look like empty accounts. An unreadable list throws: nothing is written.
 */
async function offLimits(user) {
  if (user.role === 'admin' || !/^\d+$/.test(user.phone_number || '')) return true;
  const row = await one(db().from('app_settings').select('value').eq('key', 'portal_analytics_only'));
  return !!row && JSON.stringify(row.value || '').includes(user.id);
}

const emisOf = (s) => (s.emis == null ? '' : String(s.emis).trim()) || null;
const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '');

/** The key coach records use for a school: its EMIS, else the key a coach already holds it by, else one from its name. */
async function schoolKey(school) {
  const emis = emisOf(school);
  if (emis) return `niete:${emis}`;
  const held = await one(db().from('leader_schools').select('school_ext_id').eq('school_id', school.id));
  if (held && held.school_ext_id) return held.school_ext_id;
  return `niete:${[slug(school.name), slug(school.id).slice(0, 8)].filter(Boolean).join('-')}`;
}

/** A school row with its key, or null. */
async function loadSchool(id) {
  if (!id) return null;
  const s = await one(db().from('schools').select(SCHOOL_COLS).eq('id', id));
  return s ? { ...s, key: await schoolKey(s) } : null;
}

/** Schools somebody can be put at: { ok, schools } or the refusal. */
async function openSchools(ids) {
  const schools = [];
  for (const id of ids) {
    // eslint-disable-next-line no-await-in-loop
    const s = await loadSchool(id);
    if (!s) return no('school_not_found');
    if (s.is_active === false || s.merged_into_id) return no('school_inactive', { schoolName: s.name });
    schools.push(s);
  }
  return { ok: true, schools };
}

const holdings = (coachId) => rows(db().from('leader_schools').select('school_id, school_ext_id, school_name').eq('leader_user_id', coachId));

/** Audit rows, as this portal. The change stands if the record is refused; the refusal is logged. */
async function writeAudit(list) {
  const { error } = await db().from('leader_roster_audit')
    .insert(list.map((r) => ({ ...r, detail: { ...(r.detail || {}), via: VIA } })));
  if (error) logToFile('user admin: audit row refused, the change stands', { code: error.code || null, error: error.message }, 'error');
  return error ? 0 : list.length;
}

function auditRow(actorUserId, person, action, over = {}) {
  return {
    action, actor_user_id: actorUserId, affected_leader_user_id: null, teacher_ext_id: person.id || null,
    teacher_phone_e164: person.phone_number || null, teacher_name: person.name || null,
    from_school_ext_id: null, to_school_ext_id: null, detail: {}, ...over,
  };
}

/** The port commitAdd / commitRemovals take (observe-teacher-admin.service _supabaseDb), for one school and one role. */
function portFor(school, role) {
  const update = async (patch, userId, blankCol) => {
    let q = db().from('users').update(patch).eq('id', userId);
    if (blankCol) q = q.is(blankCol, null);
    const { error } = await q;
    return !error;
  };
  return {
    myschool: async () => ({
      school_ext_id: school.key, school_id: school.id, school_name: school.name, emis: emisOf(school),
      region: school.region || null, is_probable_test: school.is_probable_test === true,
    }),
    schoolOf: async (id) => {
      const s = await loadSchool(id);
      return s && { school_id: s.id, school_name: s.name, emis: emisOf(s), school_ext_id: s.key };
    },
    userByPhone: (phone) => one(db().from('users').select(USER_COLS).eq('phone_number', phone)),
    regionOwner: (region) => require('../region-registry').organizationForRegion(db(), region).catch(() => null),
    fillRegion: ({ userId, region }) => update({ region }, userId, 'region'),
    fillOrganization: ({ userId, organization }) => update({ organization }, userId, 'organization'),
    setUserSchool: async ({ userId, schoolId, promoteToTeacher }) => {
      if (await update({ school_id: schoolId, ...(promoteToTeacher ? { role: 'teacher' } : {}) }, userId)) return true;
      throw new Error('school not written');
    },
    fillBlankName: ({ userId, name, seen }) => (String(seen || '').trim() ? false : update({ name }, userId)),
    createTeacher: async ({ phone, name, schoolId, organization }) => (await rows(db().from('users').insert({
      phone_number: phone, name, role: role || 'teacher', school_id: schoolId, ...(organization ? { organization } : {}),
    }).select('id')))[0] || null,
    usersByIds: (ids) => rows(db().from('users').select(USER_COLS).in('id', ids)),
    cancelUpcomingMany: async ({ schoolExtId, teacherExtIds }) => (await rows(db().from('observation_schedules')
      .update({ status: 'cancelled', updated_at: new Date().toISOString() })
      .eq('school_ext_id', schoolExtId).in('teacher_ext_id', teacherExtIds).eq('status', 'upcoming').select('id'))).length,
    clearSchoolForUsers: async (ids) => {
      const { error } = await db().from('users').update({ school_id: null }).in('id', ids);
      return !error;
    },
    // The writers name the actor as the leader whose list changed; an admin has no list.
    writeAudit: (list) => writeAudit(list.map((r) => ({ ...r, affected_leader_user_id: null }))),
  };
}

module.exports = { VIA, USER_COLS, db, no, rows, one, asAdmin, offLimits, emisOf, loadSchool, openSchools, holdings, writeAudit, auditRow, portFor };
