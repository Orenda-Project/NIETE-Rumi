'use strict';
/**
 * bd-d2bdah — the test cohort. A teacher flagged is_test_user who adds a school makes a row that is marked
 * is_probable_test (so it never reaches a real teacher's search, a dashboard or a coach). The operator tests the new
 * flow with such numbers, so for THOSE numbers (and only those) the duplicate gate, the browse list, the pick check and
 * the invite landing must see the schools other test numbers added. A real teacher never sees a test-made school, and a
 * roster row that is flagged as a test (not teacher-created) stays hidden from everyone.
 */
const { makeDb } = require('./_fake-db');
let mockDb;
jest.mock('../../bot/shared/config/supabase', () => ({ from: (t) => mockDb.from(t) }));
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn(), logError: jest.fn(), logWarn: jest.fn() }));

const Create = require('../../bot/shared/services/schools/school-create.service');
const Search = require('../../bot/shared/services/schools/school-search.service');
const Invite = require('../../bot/shared/services/schools/school-invite.service');

const S = (id, name, region, extra = {}) => ({ id, name, region, emis: null, is_active: true, is_probable_test: false, district: null, source_system: 'fde_production', school_type: null, merged_into_id: null, ...extra });
const MADE_BY_TESTER = S('t-1', 'Hilltop Academy', 'Sihala', { is_probable_test: true, source_system: 'teacher_created' });
const ROSTER_TEST = S('t-2', 'Hilltop Roster Test', 'Sihala', { is_probable_test: true, source_system: 'fde_production' });
const REAL = S('r-1', 'Noor Model School', 'Sihala');
const AREA = { id: 'r:Sihala', title: 'Sihala', region: 'Sihala', district: null };

beforeEach(() => {
  mockDb = makeDb({ schools: [MADE_BY_TESTER, ROSTER_TEST, REAL], users: [] });
  Create._resetCache(); Search._resetCache();
});

describe('the duplicate gate', () => {
  test('a real teacher is not compared with a school a test number made', async () => {
    expect((await Create.checkDuplicate({ name: 'Hilltop Akademy', emis: '', area: AREA })).kind).toBe('none');
  });
  test('a test number is compared with the schools other test numbers made', async () => {
    const r = await Create.checkDuplicate({ name: 'Hilltop Akademy', emis: '', area: AREA, includeTest: true });
    expect(r.kind).toBe('similar');
    expect(r.school.id).toBe('t-1');
  });
  test('a roster row flagged as a test stays hidden from a test number too', async () => {
    const r = await Create.checkDuplicate({ name: 'Hilltop Roster Test', emis: '', area: AREA, includeTest: true });
    expect(r.school && r.school.id).not.toBe('t-2');
  });
});

describe('the lists and the pick check', () => {
  test('browse and search hide a test-made school from a real teacher and show it to a test number', async () => {
    expect((await Search.listSchoolsInArea(AREA)).map((s) => s.id)).toEqual(['r-1']);
    expect((await Search.listSchoolsInArea(AREA, { includeTest: true })).map((s) => s.id).sort()).toEqual(['r-1', 't-1']);
    expect(await Search.searchSchoolsInArea('hilltop', { area: AREA })).toEqual([]);
    expect((await Search.searchSchoolsInArea('hilltop', { area: AREA, includeTest: true })).map((s) => s.id)).toEqual(['t-1']);
  });
  test('findPickableSchool: the same rule, from the cache and from the table', async () => {
    expect(await Search.findPickableSchool('t-1')).toBeNull();
    expect(await Search.findPickableSchool('t-1', { includeTest: true })).toMatchObject({ id: 't-1' });
    expect(await Search.findPickableSchool('t-2', { includeTest: true })).toBeNull();
    Search._resetCache();
    mockDb.rows('schools').push(S('t-3', 'Fresh Test Made', 'Sihala', { is_probable_test: true, source_system: 'teacher_created' }));
    expect(await Search.findPickableSchool('t-3')).toBeNull();
    expect(await Search.findPickableSchool('t-3', { includeTest: true })).toMatchObject({ id: 't-3' });
  });
  test('the plain search (the v6 path) never shows a test-made school', async () => {
    expect((await Search.searchSchools('hilltop')).map((s) => s.id)).toEqual([]);
  });
});

describe('the invite landing', () => {
  test('a code for a school a test number made still lands (only its holder can reach it)', async () => {
    mockDb.rows('school_invites').push({ id: 'i-1', code: 'ABC234', school_id: 't-1', inviter_user_id: 'u-1', expires_at: '2027-01-01T00:00:00Z', max_uses: 40, revoked_at: null });
    const r = await Invite.check({ code: 'ABC234', userId: 'u-2', now: new Date('2026-12-11T10:00:00Z') });
    expect(r.ok).toBe(true);
  });
  test('a code for a roster row flagged as a test does not', async () => {
    mockDb.rows('school_invites').push({ id: 'i-2', code: 'DEF234', school_id: 't-2', inviter_user_id: 'u-1', expires_at: '2027-01-01T00:00:00Z', max_uses: 40, revoked_at: null });
    const r = await Invite.check({ code: 'DEF234', userId: 'u-2', now: new Date('2026-12-11T10:00:00Z') });
    expect(r.ok).toBe(false);
  });
});
