'use strict';
/**
 * User management: an admin adds, edits and removes teachers, principals and coaches at any school.
 * Rules and refusals: docs/features/user-management.md. A teacher's or principal's school is users.school_id; a coach's
 * schools are their leader_schools rows. Every function answers { ok } and never says who else holds a taken number.
 */
const TA = require('../observe/observe-teacher-admin.service');
const TE = require('../observe/teacher-edit.service');
const Commit = require('../observe/teacher-edit-commit.service');
const { removeSchoolForCoach, ROW_SOURCE } = require('../observe/observe-school-admin.service');
const { homePatch } = require('../observer-home');
const { teacherLevelOf } = require('../../utils/teacher-level');
const { logToFile } = require('../../utils/logger');
const { tk } = require('../quiz/web-quiz-kid');
const {
  USER_COLS, db, no, rows, one, asAdmin, offLimits, emisOf, loadSchool, openSchools, holdings, writeAudit, auditRow, portFor,
} = require('./admin-db');

const ROLES = Object.freeze(['teacher', 'principal', 'coach']);
const NAME_MAX = 80;

const cleanName = (v) => String(v == null ? '' : v).trim().replace(/\s+/g, ' ').slice(0, NAME_MAX);
const idsOf = (v) => [...new Set((Array.isArray(v) ? v : []).map((x) => String(x || '').trim()).filter(Boolean))];
const userById = (id) => one(db().from('users').select(USER_COLS).eq('id', id));
const roleOf = (u) => (ROLES.includes(u.role) ? u.role : null);

async function updateUser(userId, patch) {
  const done = await rows(db().from('users').update(patch).eq('id', userId).select('id'));
  if (!done.length) throw new Error('user not written');
}

/** Region and organization from the person's school, only where blank. */
async function fillHome(userId) {
  const patch = await homePatch(userId, null);
  if (Object.keys(patch).length) await updateUser(userId, patch);
}

function badSchoolCount(role, ids) {
  if (!ids.length) return no('school_required');
  return role !== 'coach' && ids.length > 1 ? no('one_school_only') : null;
}

const coachAudit = (actorUserId, coach, action, key) => auditRow(actorUserId, coach, action, {
  affected_leader_user_id: coach.id, [action === 'add' ? 'to_school_ext_id' : 'from_school_ext_id']: key, detail: { what: 'coach_school' },
});

async function holdSchools(actorUserId, coach, schools) {
  const held = new Set((await holdings(coach.id)).map((h) => h.school_id));
  const fresh = schools.filter((s) => !held.has(s.id));
  if (!fresh.length) return 0;
  await rows(db().from('leader_schools').insert(fresh.map((s) => ({
    leader_user_id: coach.id, school_ext_id: s.key, school_id: s.id, school_name: s.name, emis: emisOf(s), source: ROW_SOURCE,
  }))).select('id'));
  await writeAudit(fresh.map((s) => coachAudit(actorUserId, coach, 'add', s.key)));
  return fresh.length;
}

async function dropSchools(actorUserId, coach, list) {
  for (const h of list) {
    // eslint-disable-next-line no-await-in-loop
    const out = await removeSchoolForCoach(coach.id, h.school_ext_id);
    if (!out.ok) throw new Error('coach school not removed');
    // eslint-disable-next-line no-await-in-loop
    await writeAudit([coachAudit(actorUserId, coach, 'remove', h.school_ext_id)]);
  }
}

const cancelVisits = (col, value) => rows(db().from('observation_schedules')
  .update({ status: 'cancelled', updated_at: new Date().toISOString() }).eq(col, value).eq('status', 'upcoming').select('id'));

/**
 * The role write. To coach: off the school, open visits to them cancelled. From coach: every coach school given up and
 * their own open visits cancelled. The caller then places them at the chosen school(s).
 */
async function changeRole(actorUserId, user, role) {
  const from = roleOf(user);
  const oldSchool = user.school_id ? await loadSchool(user.school_id) : null;
  if (from === 'coach') {
    await dropSchools(actorUserId, user, await holdings(user.id));
    await cancelVisits('leader_user_id', user.id);
  }
  if (role === 'coach' && user.phone_number) await cancelVisits('teacher_ext_id', user.phone_number);
  await updateUser(user.id, { role, ...(role === 'coach' ? { school_id: null } : {}) });
  await writeAudit([auditRow(actorUserId, user, 'edit_role', {
    from_school_ext_id: role === 'coach' && oldSchool ? oldSchool.key : null, detail: { from: user.role || null, to: role },
  })]);
}

/** Returns false for a refusal by the 48-hour rule or a failed write. */
async function saveLevels(actorUserId, user, bands) {
  const { applyBandSelection } = require('../training/band-selection.service');
  const res = await applyBandSelection(user.id, bands).catch((e) => ({ ok: false, error: e.message }));
  if (!res || !res.ok) {
    logToFile('user admin: level not saved', { tk: tk(user.id), reason: (res && (res.reason || res.error)) || null }, 'warn');
    return false;
  }
  await writeAudit([auditRow(actorUserId, user, 'edit_level', { detail: { to: bands } })]);
  return true;
}

/** The levels to write: null when none were sent, nothing changed, or the person will not be a teacher. */
function levelPlan(user, role, levels) {
  if (role !== 'teacher' || !Array.isArray(levels)) return { bands: null };
  const now = teacherLevelOf(user || {});
  if (!levels.length) return now.length ? no('level_required') : { bands: null };
  const free = TE.planLevelEdit({ teacher_level: user && user.teacher_level }, levels);
  if (!free.ok) return no('level_required');
  if (free.unchanged) return { bands: null };
  const plan = TE.planLevelEdit(user || {}, levels);
  return plan.ok ? { bands: plan.bands } : no('cooldown', { hoursRemaining: plan.hoursRemaining });
}

// ── add ────────────────────────────────────────────────────────────────

/** Reads only: what adding this number would do, or why it cannot be done. */
async function planUser({ role, phone: raw, schoolIds }) {
  if (!ROLES.includes(role)) return no('invalid_role');
  const phone = TA.normaliseTeacherPhone(raw);
  if (!phone) return no('invalid_phone');
  const ids = idsOf(schoolIds);
  const bad = badSchoolCount(role, ids);
  if (bad) return bad;
  const user = await one(db().from('users').select(USER_COLS).eq('phone_number', phone));
  if (user && user.deleted_at) return no('account_closed');
  if (user && await offLimits(user)) return no('is_admin');
  if (user && user.role === 'coach' && role !== 'coach') return no('is_coach', { person: { name: user.name } });
  const open = await openSchools(ids);
  if (!open.ok) return open;
  const plan = { ok: true, phone, role, user, schools: open.schools, toSchoolName: open.schools.map((s) => s.name).join(', ') };
  if (!user) return { ...plan, outcome: 'new', needsName: true, person: null, roleChange: null };

  const at = user.role === 'coach' ? await holdings(user.id)
    : [user.school_id && await loadSchool(user.school_id)].filter(Boolean).map((s) => ({ school_id: s.id, school_name: s.name }));
  const from = roleOf(user);
  const same = from === role && ids.every((id) => at.some((h) => h.school_id === id));
  return {
    ...plan,
    outcome: same ? 'already_here' : 'move',
    needsName: !cleanName(user.name),
    person: { id: user.id, name: user.name, role: from, schoolName: at.map((h) => h.school_name).join(', ') || null },
    roleChange: from && from !== role ? { from, to: role } : null,
  };
}

const checkUser = ({ actorUserId, ...args }) => asAdmin(actorUserId, async () => {
  const p = await planUser(args);
  if (!p.ok) return p;
  const { ok, outcome, phone, person, needsName, roleChange, toSchoolName } = p;
  return { ok, outcome, phone, person, needsName, roleChange, toSchoolName };
});

async function addCoach(actorUserId, plan, name) {
  let coach = plan.user;
  if (!coach) {
    const [made] = await rows(db().from('users').insert({ phone_number: plan.phone, name, role: 'coach', school_id: null }).select('id'));
    coach = { id: made.id, name, phone_number: plan.phone, role: 'coach' };
    await writeAudit([auditRow(actorUserId, coach, 'add', { detail: { role: 'coach', createdUser: made.id } })]);
  } else {
    if (plan.needsName) await updateUser(coach.id, { name });
    if (coach.role !== 'coach') await changeRole(actorUserId, coach, 'coach');
  }
  await holdSchools(actorUserId, coach, plan.schools);
  return coach.id;
}

async function addToSchool(actorUserId, plan, name) {
  const [school] = plan.schools;
  if (plan.roleChange) await changeRole(actorUserId, plan.user, plan.role);
  await TA.commitAdd({ actorLeaderUserId: actorUserId, schoolExtId: school.key, rawPhone: plan.phone, name }, { db: portFor(school, plan.role) });
  const saved = await one(db().from('users').select(USER_COLS).eq('phone_number', plan.phone));
  if (!saved || saved.school_id !== school.id) throw new Error('user not placed');
  if (plan.needsName && !cleanName(saved.name)) await updateUser(saved.id, { name });
  // The writer makes an account with no role a teacher; the admin may have said principal.
  if (saved.role !== plan.role) await changeRole(actorUserId, saved, plan.role);
  return saved.id;
}

const addUser = ({ actorUserId, name: rawName, levels, ...args }) => asAdmin(actorUserId, async () => {
  const plan = await planUser(args);
  if (!plan.ok) return plan;
  const name = cleanName(rawName);
  if (plan.needsName && !name) return no('name_required');
  let userId;
  try {
    if (plan.outcome === 'already_here') userId = plan.user.id;
    else userId = await (plan.role === 'coach' ? addCoach : addToSchool)(actorUserId, plan, name);
  } catch (e) {
    // Two admins adding one number at once: the second is told to look again, never given a second account.
    if (e.code === '23505' || /duplicate key/i.test(e.message)) return no('just_added');
    throw e;
  }
  await fillHome(userId);
  const out = { ok: true, outcome: plan.outcome, userId, toSchoolName: plan.toSchoolName };
  const user = await userById(userId);
  const lp = levelPlan(user, plan.role, Array.isArray(levels) && levels.length ? levels : null);
  if (lp.ok === false || (lp.bands && !(await saveLevels(actorUserId, user, lp.bands)))) out.warning = 'level_not_saved';
  return out;
});

// ── edit ───────────────────────────────────────────────────────────────

/**
 * null = the number does not change; otherwise { phone } or the refusal. Moving a number closes the account that held it,
 * so only an empty one gives way: no role, no school, no history. A mistyped number must never close a working account.
 */
async function phonePlan(user, raw) {
  if (raw === undefined || String(raw).trim() === user.phone_number) return null;
  const phone = TA.normaliseTeacherPhone(raw);
  if (!phone) return no('invalid_phone');
  if (phone === user.phone_number) return null;
  const holder = await one(db().from('users').select('id, role, school_id, phone_number, deleted_at').eq('phone_number', phone));
  if (holder && (holder.deleted_at || roleOf(holder) || holder.school_id || await offLimits(holder))) return no('taken');
  if (TE.classifyTarget(await Commit.loadTargetWithHistory(phone)) === TE.CASE_TAKEN) return no('taken');
  return { phone };
}

async function movePhone(actorUserId, user, toPhone) {
  const fromPhone = user.phone_number;
  const move = await Commit.moveNumber({
    userId: user.id, fromPhone, toPhone, target: await Commit.loadTargetWithHistory(toPhone), actor: actorUserId,
  });
  if (!move.ok) return move;
  const audit = (detail) => writeAudit([auditRow(actorUserId, user, 'edit_phone', { detail })]);
  await audit(Commit.moveDetail(fromPhone, toPhone, move));
  await require('../identity/repoint-retired').repointRetired({ userId: user.id, toPhone }, audit);
  return move;
}

const editUser = ({ actorUserId, userId, changes: c = {} }) => asAdmin(actorUserId, async () => {
  let user = await userById(userId);
  if (!user || user.deleted_at || await offLimits(user)) return no('not_found');

  // Everything is checked before anything is written.
  if (c.role !== undefined && !ROLES.includes(c.role)) return no('invalid_role');
  const from = roleOf(user);
  const role = c.role || from;
  const roleChanges = role !== from;

  const sameName = c.name === undefined || (cleanName(c.name) && cleanName(c.name) === cleanName(user.name));
  const name = sameName ? { unchanged: true } : TE.planNameEdit(user, cleanName(c.name));
  if (!name.unchanged && !name.ok) return no('name_required');

  const current = from === 'coach' ? await holdings(user.id) : [];
  const currentIds = from === 'coach' ? current.map((h) => h.school_id) : [user.school_id].filter(Boolean);
  // A teacher made principal stays where they are; to or from coach, the schools must be chosen again.
  const mustChoose = roleChanges && (role === 'coach' || from === 'coach');
  const wanted = c.schoolIds === undefined ? (mustChoose ? [] : currentIds) : idsOf(c.schoolIds);
  if (wanted.length || currentIds.length || mustChoose) {
    const bad = badSchoolCount(role, wanted);
    if (bad) return bad;
  }
  if (wanted.length && !role) return no('invalid_role');
  const open = await openSchools(wanted.filter((id) => mustChoose || !currentIds.includes(id)));
  if (!open.ok) return open;

  const lp = levelPlan(user, role, c.levels);
  if (lp.ok === false) return lp;
  const phone = await phonePlan(user, c.phone);
  if (phone && phone.ok === false) return phone;

  const changed = [];
  if (phone) {
    const move = await movePhone(actorUserId, user, phone.phone);
    if (!move.ok) return no(move.reason);
    user = { ...user, phone_number: phone.phone };
    changed.push('phone');
  }
  if (!name.unchanged) {
    await updateUser(user.id, name.patch);
    await writeAudit([auditRow(actorUserId, user, 'edit_name', { detail: { to: name.name } })]);
    user = { ...user, name: name.name };
    changed.push('name');
  }
  if (roleChanges) {
    await changeRole(actorUserId, user, role);
    user = { ...user, role };
    changed.push('role');
  }
  if (role === 'coach') {
    const gone = roleChanges ? [] : current.filter((h) => !wanted.includes(h.school_id));
    const added = await holdSchools(actorUserId, user, open.schools);
    await dropSchools(actorUserId, user, gone);
    if (added || gone.length) changed.push('school');
  } else if (open.schools.length) {
    const [to] = open.schools;
    const old = from === 'coach' ? null : await loadSchool(user.school_id);
    await updateUser(user.id, { school_id: to.id });
    await writeAudit([auditRow(actorUserId, user, 'move', {
      from_school_ext_id: old ? old.key : null, to_school_ext_id: to.key, detail: { wasRole: from },
    })]);
    changed.push('school');
  }
  if (roleChanges || open.schools.length) await fillHome(user.id);
  const out = { ok: true, userId: user.id, changed };
  if (lp.bands) {
    if (await saveLevels(actorUserId, user, lp.bands)) changed.push('level');
    else out.warning = 'level_not_saved';
  }
  return out;
});

// ── remove ─────────────────────────────────────────────────────────────

const removeUser = ({ actorUserId, userId, reason }) => asAdmin(actorUserId, async () => {
  const user = await userById(userId);
  if (!user || user.deleted_at || await offLimits(user)) return no('not_found');
  const why = cleanName(reason) || null;
  if (user.role === 'coach') {
    const list = await holdings(user.id);
    if (!list.length) return no('no_school');
    await dropSchools(actorUserId, user, list);
    return { ok: true, schoolName: list.map((h) => h.school_name).join(', ') };
  }
  const school = await loadSchool(user.school_id);
  if (!school) return no('no_school');
  const out = await TA.commitRemovals({
    actorLeaderUserId: actorUserId, schoolExtId: school.key, userIds: [user.id], reason: why,
  }, { db: portFor(school) });
  return out.ok ? { ok: true, schoolName: school.name } : no(out.reason);
});

module.exports = { ROLES, checkUser, addUser, editUser, removeUser };
