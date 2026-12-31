'use strict';
/**
 * User management, bot side: an admin adds, edits and removes people at ANY school, and manages schools.
 * The /observe writers run for real over an in-memory database; only the training writer is faked.
 */
const { createMemorySupabase } = require('../fixtures/memory-supabase');

const ADMIN = 'u-admin';
const P = { teacher: '923001110001', principal: '923001110002', coach: '923001110003', admin: '923001110004', shell: '923001110005', dash: '923001110006', other: '923001110007', fresh: '923001110099' };

let db;
let Users;
let Schools;
let applyBandSelection;

const user = (id) => db.tables.users.find((u) => u.id === id);
const byPhone = (p) => db.tables.users.find((u) => u.phone_number === p);
const held = (id) => db.tables.leader_schools.filter((r) => r.leader_user_id === id).map((r) => r.school_id).sort();
const audits = () => db.tables.leader_roster_audit || [];

beforeEach(() => {
  jest.resetModules();
  const row = (id, phone, role, school, extra = {}) => ({
    id, phone_number: phone, name: `Name ${id}`, role, school_id: school, region: 'Tarnol', organization: 'niete',
    teacher_level: role === 'teacher' ? ['PRIMARY'] : null, teacher_level_updated_at: null, deleted_at: null, is_test_user: false, ...extra,
  });
  db = createMemorySupabase({
    users: [
      row(ADMIN, P.admin, 'admin', null),
      row('u-teacher', P.teacher, 'teacher', 's-a'),
      row('u-principal', P.principal, 'principal', 's-a'),
      row('u-coach', P.coach, 'coach', null),
      row('u-shell', P.shell, 'unregistered', null),
      row('u-dash', P.dash, 'unregistered', null),
      row('u-dash-name', 'analytics:fde', 'unregistered', null),
      row('u-other', P.other, 'teacher', 's-noemis'),
    ],
    schools: [
      { id: 's-a', name: 'School A', emis: '101', region: 'Tarnol', district: null, is_active: true, is_probable_test: false },
      { id: 's-b', name: 'School B', emis: '102', region: 'Tarnol', district: null, is_active: true, is_probable_test: false },
      { id: 's-noemis', name: 'Community School Dapa', emis: null, region: 'Tarnol', district: null, is_active: true, is_probable_test: false },
      { id: 's-off', name: 'Closed School', emis: '103', region: 'Tarnol', district: null, is_active: false, is_probable_test: false },
    ],
    leader_schools: [{ id: 'l1', leader_user_id: 'u-coach', school_ext_id: 'niete:101', school_id: 's-a', school_name: 'School A', emis: '101', source: 'niete_ict' }],
    leader_teachers: [],
    leader_roster_audit: [],
    observation_schedules: [{ id: 'v1', leader_user_id: 'u-coach', teacher_ext_id: P.teacher, school_ext_id: 'niete:101', status: 'upcoming' }],
    training_certificates: [], training_assessment_attempts: [], teacher_training_progress: [], coaching_sessions: [],
    region_features: [{ region: 'tarnol', display_name: 'Tarnol', organization: 'niete', is_active: true }],
    app_settings: [{ key: 'portal_analytics_only', value: ['u-dash'] }],
  }, { unique: { users: ['phone_number'] } });
  jest.doMock('../../bot/shared/config/supabase', () => db);
  jest.doMock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn() }));
  jest.doMock('../../bot/shared/services/identity/repoint-retired', () => ({ repointRetired: jest.fn().mockResolvedValue(null) }));
  applyBandSelection = jest.fn().mockResolvedValue({ ok: true });
  jest.doMock('../../bot/shared/services/training/band-selection.service', () => ({ applyBandSelection }));
  Users = require('../../bot/shared/services/user-admin/user-admin.service');
  Schools = require('../../bot/shared/services/user-admin/school-admin.service');
});
afterEach(() => jest.resetModules());

const add = (o) => Users.addUser({ actorUserId: ADMIN, ...o });
const edit = (userId, changes) => Users.editUser({ actorUserId: ADMIN, userId, changes });

describe('who may', () => {
  test.each(['u-coach', 'u-principal', 'u-teacher', 'nobody', null])('%s is refused and nothing is written', async (actorUserId) => {
    const before = JSON.stringify(db.tables);
    const calls = [
      Users.checkUser({ actorUserId, role: 'teacher', phone: P.fresh, schoolIds: ['s-a'] }),
      Users.addUser({ actorUserId, role: 'teacher', phone: P.fresh, name: 'X Y', schoolIds: ['s-a'] }),
      Users.editUser({ actorUserId, userId: 'u-teacher', changes: { name: 'Zed' } }),
      Users.removeUser({ actorUserId, userId: 'u-teacher' }),
      Schools.createSchool({ actorUserId, name: 'New School', emis: '900', areaId: 'r:Tarnol' }),
      Schools.editSchool({ actorUserId, schoolId: 's-a', changes: { name: 'Zed School' } }),
      Schools.setSchoolActive({ actorUserId, schoolId: 's-b', active: false }),
    ];
    for (const c of calls) expect(await c).toEqual({ ok: false, reason: 'not_admin' });
    expect(JSON.stringify(db.tables)).toBe(before);
  });

  test('a closed admin account is refused', async () => {
    user(ADMIN).deleted_at = '2026-01-01';
    expect(await add({ role: 'teacher', phone: P.fresh, name: 'X Y', schoolIds: ['s-a'] })).toEqual({ ok: false, reason: 'not_admin' });
  });
});

describe('add', () => {
  test('a new teacher at a school no coach holds, with a level, recorded as the admin', async () => {
    const out = await add({ role: 'teacher', phone: '0300 1110099', name: ' Sara Khan ', schoolIds: ['s-b'], levels: ['MIDDLE'] });
    expect(out).toMatchObject({ ok: true, outcome: 'new' });
    expect(byPhone(P.fresh)).toMatchObject({ name: 'Sara Khan', role: 'teacher', school_id: 's-b' });
    expect(applyBandSelection).toHaveBeenCalledWith(byPhone(P.fresh).id, ['MIDDLE']);
    expect(audits()[0]).toMatchObject({ action: 'add', actor_user_id: ADMIN, affected_leader_user_id: null, to_school_ext_id: 'niete:102', detail: { via: 'admin_portal' } });
  });

  test('a new principal is created as a principal', async () => {
    await add({ role: 'principal', phone: P.fresh, name: 'Sara Khan', schoolIds: ['s-b'] });
    expect(byPhone(P.fresh)).toMatchObject({ role: 'principal', school_id: 's-b' });
  });

  test('a number on record is moved, never duplicated', async () => {
    const n = db.tables.users.length;
    expect(await Users.checkUser({ actorUserId: ADMIN, role: 'teacher', phone: P.teacher, schoolIds: ['s-b'] }))
      .toMatchObject({ ok: true, outcome: 'move', person: { name: 'Name u-teacher', role: 'teacher', schoolName: 'School A' }, toSchoolName: 'School B' });
    expect(user('u-teacher').school_id).toBe('s-a');
    await add({ role: 'teacher', phone: P.teacher, schoolIds: ['s-b'] });
    expect(user('u-teacher').school_id).toBe('s-b');
    expect(db.tables.users).toHaveLength(n);
  });

  test('a new coach takes several schools, one of them without an EMIS', async () => {
    const out = await add({ role: 'coach', phone: P.fresh, name: 'Bilal Ahmed', schoolIds: ['s-a', 's-noemis'] });
    expect(out).toMatchObject({ ok: true, outcome: 'new' });
    const c = byPhone(P.fresh);
    expect(c).toMatchObject({ role: 'coach', school_id: null });
    expect(held(c.id)).toEqual(['s-a', 's-noemis']);
    expect(held('u-coach')).toEqual(['s-a']);
    const key = db.tables.leader_schools.find((r) => r.school_id === 's-noemis').school_ext_id;
    expect(key).toMatch(/^niete:[a-z0-9-]{1,58}$/);
  });

  test.each([
    ['a coach as a teacher', { role: 'teacher', phone: P.coach }, 'is_coach'],
    ['an admin as a teacher', { role: 'teacher', phone: P.admin }, 'is_admin'],
    ['a bad number', { role: 'teacher', phone: '12345' }, 'invalid_phone'],
    ['a made-up role', { role: 'admin', phone: P.fresh }, 'invalid_role'],
    ['no name for a new number', { role: 'teacher', phone: P.fresh, name: ' ' }, 'name_required'],
    ['no school', { role: 'teacher', phone: P.fresh, schoolIds: [] }, 'school_required'],
    ['two schools for a teacher', { role: 'teacher', phone: P.fresh, schoolIds: ['s-a', 's-b'] }, 'one_school_only'],
    ['a deactivated school', { role: 'teacher', phone: P.fresh, schoolIds: ['s-off'] }, 'school_inactive'],
    ['an unknown school', { role: 'teacher', phone: P.fresh, schoolIds: ['nope'] }, 'school_not_found'],
  ])('refuses %s and writes nothing', async (_n, o, reason) => {
    const before = JSON.stringify(db.tables);
    expect(await add({ name: 'Some Name', schoolIds: ['s-b'], ...o })).toMatchObject({ ok: false, reason });
    expect(JSON.stringify(db.tables)).toBe(before);
  });

  test('a closed account is refused, not revived', async () => {
    user('u-teacher').deleted_at = '2026-01-01';
    expect(await add({ role: 'teacher', phone: P.teacher, schoolIds: ['s-b'] })).toMatchObject({ ok: false, reason: 'account_closed' });
  });

  test('the person is still added when the level cannot be saved, and it is said', async () => {
    applyBandSelection.mockResolvedValue({ ok: false, reason: 'cooldown', hoursRemaining: 5 });
    expect(await add({ role: 'teacher', phone: P.fresh, name: 'Sara Khan', schoolIds: ['s-b'], levels: ['HIGH'] }))
      .toMatchObject({ ok: true, warning: 'level_not_saved' });
  });
});

describe('edit', () => {
  test('name, school and level together', async () => {
    const out = await edit('u-teacher', { name: 'New Name', schoolIds: ['s-b'], levels: ['PRIMARY', 'MIDDLE'] });
    expect(out).toMatchObject({ ok: true });
    expect(user('u-teacher')).toMatchObject({ name: 'New Name', school_id: 's-b' });
    expect(applyBandSelection).toHaveBeenCalledWith('u-teacher', ['PRIMARY', 'MIDDLE']);
    expect(audits().map((a) => a.action).sort()).toEqual(['edit_level', 'edit_name', 'move']);
    expect(audits().every((a) => a.actor_user_id === ADMIN && a.detail.via === 'admin_portal')).toBe(true);
  });

  test('nothing changed writes nothing', async () => {
    const before = JSON.stringify(db.tables);
    expect(await edit('u-teacher', { name: 'Name u-teacher', phone: P.teacher, role: 'teacher', schoolIds: ['s-a'], levels: ['PRIMARY'] })).toMatchObject({ ok: true, changed: [] });
    expect(JSON.stringify(db.tables)).toBe(before);
  });

  test('a free number; an empty account on the number is retired', async () => {
    expect(await edit('u-teacher', { phone: P.fresh })).toMatchObject({ ok: true });
    expect(user('u-teacher').phone_number).toBe(P.fresh);
    expect(await edit('u-teacher', { phone: P.shell })).toMatchObject({ ok: true });
    expect(user('u-shell').phone_number).toBe('merged:u-shell');
  });

  test.each([P.coach, P.principal, P.admin])('a number of a coach, principal or admin (%s) is taken, even with no history', async (phone) => {
    const before = JSON.stringify(db.tables.users);
    expect(await edit('u-teacher', { phone, name: 'Changed' })).toMatchObject({ ok: false, reason: 'taken' });
    expect(JSON.stringify(db.tables.users)).toBe(before);
  });

  test.each([['role', { school_id: null }], ['school', { role: null }]])("a working account's number is taken on its %s alone: a typing slip never closes an account", async (_n, over) => {
    Object.assign(user('u-other'), over);
    const before = JSON.stringify(db.tables.users);
    expect(await edit('u-teacher', { phone: P.other })).toMatchObject({ ok: false, reason: 'taken' });
    expect(JSON.stringify(db.tables.users)).toBe(before);
  });

  test('teacher to principal', async () => {
    await edit('u-teacher', { role: 'principal' });
    expect(user('u-teacher')).toMatchObject({ role: 'principal', school_id: 's-a' });
  });

  test('teacher to coach: leaves the school, open visit cancelled, takes the chosen schools', async () => {
    expect(await edit('u-teacher', { role: 'coach' })).toMatchObject({ ok: false, reason: 'school_required' });
    expect(await edit('u-teacher', { role: 'coach', schoolIds: ['s-b'] })).toMatchObject({ ok: true });
    expect(user('u-teacher')).toMatchObject({ role: 'coach', school_id: null });
    expect(held('u-teacher')).toEqual(['s-b']);
    expect(db.tables.observation_schedules[0].status).toBe('cancelled');
  });

  test('coach to teacher: gives up coach schools, takes one school', async () => {
    expect(await edit('u-coach', { role: 'teacher', schoolIds: ['s-b'] })).toMatchObject({ ok: true });
    expect(user('u-coach')).toMatchObject({ role: 'teacher', school_id: 's-b' });
    expect(held('u-coach')).toEqual([]);
  });

  test("a coach's schools are set to exactly the chosen list", async () => {
    await edit('u-coach', { schoolIds: ['s-b', 's-noemis'] });
    expect(held('u-coach')).toEqual(['s-b', 's-noemis']);
  });

  test('a level inside the 48 hours is refused before anything is written', async () => {
    user('u-teacher').teacher_level_updated_at = new Date().toISOString();
    expect(await edit('u-teacher', { name: 'Changed', levels: ['HIGH'] })).toMatchObject({ ok: false, reason: 'cooldown' });
    expect(user('u-teacher').name).toBe('Name u-teacher');
  });

  test('an admin account cannot be edited here', async () => {
    expect(await edit(ADMIN, { role: 'teacher', schoolIds: ['s-a'] })).toMatchObject({ ok: false, reason: 'not_found' });
  });
});

test('dashboard (analytics) accounts are out of reach: by number, by id, or as the number to move to', async () => {
  const before = JSON.stringify(db.tables);
  expect(await add({ role: 'teacher', phone: P.dash, name: 'X Y', schoolIds: ['s-a'] })).toMatchObject({ ok: false, reason: 'is_admin' });
  expect(await edit('u-dash', { phone: P.fresh })).toMatchObject({ ok: false, reason: 'not_found' });
  expect(await edit('u-dash-name', { phone: P.fresh })).toMatchObject({ ok: false, reason: 'not_found' });
  expect(await Users.removeUser({ actorUserId: ADMIN, userId: 'u-dash' })).toMatchObject({ ok: false, reason: 'not_found' });
  expect(await edit('u-teacher', { phone: P.dash })).toMatchObject({ ok: false, reason: 'taken' });
  expect(JSON.stringify(db.tables)).toBe(before);
});

test('someone already at the school without a name or a role gets both', async () => {
  Object.assign(user('u-shell'), { name: null, school_id: 's-a' });
  await add({ role: 'teacher', phone: P.shell, name: 'Hina Noor', schoolIds: ['s-a'] });
  expect(user('u-shell')).toMatchObject({ name: 'Hina Noor', role: 'teacher', school_id: 's-a' });
});

describe('remove', () => {
  test('a teacher leaves the school; the account stays', async () => {
    expect(await Users.removeUser({ actorUserId: ADMIN, userId: 'u-teacher', reason: 'left' })).toMatchObject({ ok: true });
    expect(user('u-teacher')).toMatchObject({ school_id: null, role: 'teacher', deleted_at: null });
    expect(audits()[0]).toMatchObject({ action: 'remove', actor_user_id: ADMIN, detail: { via: 'admin_portal', reason: 'left' } });
  });
  test('a coach leaves every school and stays a coach', async () => {
    expect(await Users.removeUser({ actorUserId: ADMIN, userId: 'u-coach' })).toMatchObject({ ok: true });
    expect(held('u-coach')).toEqual([]);
    expect(user('u-coach').role).toBe('coach');
    expect(user('u-teacher').school_id).toBe('s-a');
  });
  test('someone at no school: nothing to remove', async () => {
    user('u-teacher').school_id = null;
    expect(await Users.removeUser({ actorUserId: ADMIN, userId: 'u-teacher' })).toMatchObject({ ok: false, reason: 'no_school' });
  });
});

describe('schools', () => {
  const school = (id) => db.tables.schools.find((s) => s.id === id);

  test('add; the same EMIS is refused', async () => {
    const out = await Schools.createSchool({ actorUserId: ADMIN, name: 'Model School Golra', emis: '900', areaId: 'r:Tarnol' });
    expect(out).toMatchObject({ ok: true });
    expect(school(out.schoolId)).toMatchObject({ name: 'Model School Golra', emis: '900', region: 'Tarnol', is_active: true, created_by_user_id: ADMIN });
    expect(await Schools.createSchool({ actorUserId: ADMIN, name: 'Another Name Entirely', emis: '900', areaId: 'r:Tarnol' })).toMatchObject({ ok: false, reason: 'duplicate_emis' });
  });

  test('a bad name, a bad EMIS and an unknown sector are refused', async () => {
    const make = (o) => Schools.createSchool({ actorUserId: ADMIN, name: 'Fine Name', emis: '', areaId: 'r:Tarnol', ...o });
    expect(await make({ name: 'x' })).toMatchObject({ reason: 'invalid_name' });
    expect(await make({ emis: 'abc' })).toMatchObject({ reason: 'invalid_emis' });
    expect(await make({ areaId: 'r:Nowhere' })).toMatchObject({ reason: 'invalid_area' });
  });

  test('rename reaches the coach list; an EMIS that is set does not change', async () => {
    expect(await Schools.editSchool({ actorUserId: ADMIN, schoolId: 's-a', changes: { name: 'School A Renamed' } })).toMatchObject({ ok: true });
    expect(school('s-a').name).toBe('School A Renamed');
    expect(db.tables.leader_schools[0].school_name).toBe('School A Renamed');
    expect(await Schools.editSchool({ actorUserId: ADMIN, schoolId: 's-a', changes: { emis: '777' } })).toMatchObject({ ok: false, reason: 'emis_fixed' });
  });

  test('deactivate only when empty, then reactivate', async () => {
    expect(await Schools.setSchoolActive({ actorUserId: ADMIN, schoolId: 's-a', active: false })).toEqual({ ok: false, reason: 'has_people', people: 2, coaches: 1 });
    expect(school('s-a').is_active).toBe(true);
    expect(await Schools.setSchoolActive({ actorUserId: ADMIN, schoolId: 's-b', active: false })).toMatchObject({ ok: true });
    expect(school('s-b').is_active).toBe(false);
    expect(await Schools.setSchoolActive({ actorUserId: ADMIN, schoolId: 's-b', active: true })).toMatchObject({ ok: true });
    expect(school('s-b').is_active).toBe(true);
  });
});
