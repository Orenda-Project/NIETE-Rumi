'use strict';
/**
 * bd-d2bdah — the review queue and the reversible merge. A school a teacher added starts unreviewed. A reviewer (the data
 * owner) confirms it, edits it, or merges it into the school it duplicates: its teachers, coach links and invite codes move
 * to the kept school, the copy is made inactive and points at the kept one, and a log row makes the whole thing reversible.
 * Nothing is deleted.
 */
const { makeDb } = require('./_fake-db');
let mockDb;
jest.mock('../../bot/shared/config/supabase', () => ({ from: (t) => mockDb.from(t) }));
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn(), logError: jest.fn(), logWarn: jest.fn() }));

const Review = require('../../bot/shared/services/schools/school-review.service');

const base = { is_active: true, is_probable_test: false, merged_into_id: null, reviewed_at: null, district: null, emis: null };
const seed = () => ({
  schools: [
    { ...base, id: 'real-1', name: 'Noor Community School', region: 'Nilore', source_system: 'fde_production', emis: '555' },
    { ...base, id: 'tc-1', name: 'Noor Comunity Scool', region: 'Nilore', source_system: 'teacher_created', school_type: 'formal', created_by_user_id: 'u-1', possible_duplicate_of: 'real-1', created_at: '2026-12-10T08:00:00Z' },
    { ...base, id: 'tc-2', name: 'Al Huda School', region: 'Nilore', source_system: 'teacher_created', school_type: 'nfe', created_by_user_id: 'u-1', created_at: '2026-12-10T09:00:00Z' },
    { ...base, id: 'tc-3', name: 'Seen Already', region: 'Tarnol', source_system: 'teacher_created', created_by_user_id: 'u-5', reviewed_at: '2026-12-09T00:00:00Z', created_at: '2026-12-09T00:00:00Z' },
    { ...base, id: 'tc-test', name: 'zz test', region: 'Nilore', source_system: 'teacher_created', created_by_user_id: 'u-9', is_probable_test: true, created_at: '2026-12-10T10:00:00Z' },
  ],
  users: [
    { id: 'u-1', school_id: 'tc-1', region: 'Nilore' }, { id: 'u-2', school_id: 'tc-1', region: 'Nilore' },
    { id: 'u-3', school_id: 'real-1', region: 'Nilore' }, { id: 'u-4', school_id: 'tc-2', region: 'Nilore' },
  ],
  leader_schools: [
    { id: 'l-1', leader_user_id: 'c-1', source: 'niete_ict', school_ext_id: 'x1', school_id: 'tc-1', school_name: 'Noor Comunity Scool' },
    { id: 'l-2', leader_user_id: 'c-2', source: 'niete_ict', school_ext_id: 'x2', school_id: 'real-1', school_name: 'Noor Community School' },
  ],
  school_invites: [{ id: 'i-1', code: 'K7QM2X', school_id: 'tc-1', inviter_user_id: 'u-1' }],
  school_invite_joins: [{ id: 'j-1', invite_id: 'i-1', user_id: 'u-2' }],
  school_merges: [],
});
beforeEach(() => { mockDb = makeDb(seed()); });
const row = (t, id) => mockDb.rows(t).find((r) => r.id === id);

describe('the queue', () => {
  test('unreviewed teacher-created schools, oldest first; reviewed, merged and test rows are left out', async () => {
    const q = await Review.listQueue();
    expect(q.map((s) => s.id)).toEqual(['tc-1', 'tc-2']);
  });
  test('each entry says what a reviewer needs: type, area, who added it, teachers, the possible original', async () => {
    const [a, b] = await Review.listQueue();
    expect(a).toMatchObject({ name: 'Noor Comunity Scool', area: 'Nilore', schoolType: 'formal', teacherCount: 2, createdByUserId: 'u-1', possibleDuplicateOf: { id: 'real-1', name: 'Noor Community School' }, creatorSchoolCount: 2 });
    expect(b).toMatchObject({ name: 'Al Huda School', schoolType: 'nfe', teacherCount: 1, possibleDuplicateOf: null, secondByCreator: true });
    expect(a.secondByCreator).toBe(false);
  });
});

describe('review and edit', () => {
  test('markReviewed stamps reviewed_at once', async () => {
    const r = await Review.markReviewed('tc-2', { by: 'data-owner', now: new Date('2026-12-11T00:00:00Z') });
    expect(r.ok).toBe(true);
    expect(row('schools', 'tc-2').reviewed_at).toBe('2026-12-11T00:00:00.000Z');
    expect((await Review.listQueue()).map((s) => s.id)).toEqual(['tc-1']);
  });
  test('only a teacher-created school can be reviewed', async () => {
    expect((await Review.markReviewed('real-1', { by: 'x' })).reason).toBe('not_teacher_created');
    expect((await Review.markReviewed('nope', { by: 'x' })).reason).toBe('not_found');
  });
  test('edit changes the name and type, and moving the area moves her teachers\' sector with it', async () => {
    const r = await Review.editSchool('tc-2', { name: 'Al-Huda School', schoolType: 'formal', region: 'Tarnol' });
    expect(r.ok).toBe(true);
    expect(row('schools', 'tc-2')).toMatchObject({ name: 'Al-Huda School', school_type: 'formal', region: 'Tarnol' });
    expect(row('users', 'u-4').region).toBe('Tarnol');
  });
  test('edit refuses an empty name or an unknown type', async () => {
    expect((await Review.editSchool('tc-2', { name: ' ' })).ok).toBe(false);
    expect((await Review.editSchool('tc-2', { schoolType: 'private' })).ok).toBe(false);
  });
});

describe('merge', () => {
  test('moves teachers, coach links and invite codes to the kept school; the copy is inactive and points at it', async () => {
    const r = await Review.mergeSchool({ fromId: 'tc-1', intoId: 'real-1', by: 'data-owner' });
    expect(r.ok).toBe(true);
    expect(row('schools', 'tc-1')).toMatchObject({ merged_into_id: 'real-1', is_active: false });
    expect(row('schools', 'tc-1').reviewed_at).toBeTruthy();
    expect(['u-1', 'u-2'].map((id) => row('users', id).school_id)).toEqual(['real-1', 'real-1']);
    expect(row('users', 'u-1').region).toBe('Nilore');
    expect(row('leader_schools', 'l-1').school_id).toBe('real-1');
    expect(row('school_invites', 'i-1').school_id).toBe('real-1');
    expect(row('users', 'u-3').school_id).toBe('real-1');       // untouched
    expect(mockDb.rows('schools')).toHaveLength(5);              // nothing deleted
    const log = mockDb.rows('school_merges')[0];
    expect(log).toMatchObject({ from_school_id: 'tc-1', into_school_id: 'real-1', merged_by: 'data-owner' });
    expect(log.moved_user_ids.sort()).toEqual(['u-1', 'u-2']);
    expect(log.moved_leader_ids).toEqual(['l-1']);
    expect(log.moved_invite_ids).toEqual(['i-1']);
  });
  test('refuses: itself, a merged or inactive target, a non-teacher-created source, a missing school', async () => {
    expect((await Review.mergeSchool({ fromId: 'tc-1', intoId: 'tc-1', by: 'x' })).reason).toBe('same');
    expect((await Review.mergeSchool({ fromId: 'real-1', intoId: 'tc-1', by: 'x' })).reason).toBe('not_teacher_created');
    expect((await Review.mergeSchool({ fromId: 'tc-1', intoId: 'nope', by: 'x' })).reason).toBe('not_found');
    mockDb.rows('schools').find((s) => s.id === 'real-1').is_active = false;
    expect((await Review.mergeSchool({ fromId: 'tc-1', intoId: 'real-1', by: 'x' })).reason).toBe('target_unavailable');
  });
  test('a coach who already holds the kept school keeps her one link; the duplicate link is reported, not deleted', async () => {
    mockDb.rows('leader_schools').push({ id: 'l-3', leader_user_id: 'c-1', source: 'niete_ict', school_ext_id: 'x9', school_id: 'real-1', school_name: 'Noor Community School' });
    const r = await Review.mergeSchool({ fromId: 'tc-1', intoId: 'real-1', by: 'x' });
    expect(r.ok).toBe(true);
    expect(row('leader_schools', 'l-1').school_id).toBe('real-1');   // different ext id, so both rows stay valid
    expect(mockDb.rows('leader_schools')).toHaveLength(3);
  });
  test('unmerge puts back exactly what moved, and only what is still on the kept school', async () => {
    const m = await Review.mergeSchool({ fromId: 'tc-1', intoId: 'real-1', by: 'x' });
    row('users', 'u-2').school_id = 'tc-2';                           // she changed school since: must not be dragged back
    const u = await Review.unmerge(m.logId);
    expect(u.ok).toBe(true);
    expect(row('users', 'u-1').school_id).toBe('tc-1');
    expect(row('users', 'u-2').school_id).toBe('tc-2');
    expect(row('leader_schools', 'l-1').school_id).toBe('tc-1');
    expect(row('school_invites', 'i-1').school_id).toBe('tc-1');
    expect(row('schools', 'tc-1')).toMatchObject({ merged_into_id: null, is_active: true });
    expect(row('school_merges', m.logId).reverted_at).toBeTruthy();
    expect((await Review.unmerge(m.logId)).reason).toBe('already_reverted');
  });
});
