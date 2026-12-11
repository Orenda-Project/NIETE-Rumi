'use strict';
/**
 * bd-d2bdah — adding a school: the areas she can pick, the checks, the row that is written, and the duplicate gate
 * as the server runs it (fresh rows from the database, never the search cache).
 */
const { makeDb } = require('./_fake-db');
let mockDb;
jest.mock('../../bot/shared/config/supabase', () => ({ from: (t) => mockDb.from(t) }));
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn(), logError: jest.fn(), logWarn: jest.fn() }));

const Create = require('../../bot/shared/services/schools/school-create.service');
const Search = require('../../bot/shared/services/schools/school-search.service');

const S = (id, name, region, extra = {}) => ({ id, name, region, emis: null, is_active: true, is_probable_test: false, district: null, source_system: 'fde_production', ...extra });
const USER = { id: 'u-1', is_test_user: false };

beforeEach(() => {
  mockDb = makeDb({
    schools: [
      S('s-1', 'IMSG G-9/1', 'Urban-II', { emis: '424' }),
      S('s-2', 'IMSB (I-V) Tarnol', 'Tarnol', { emis: '901' }),
      S('s-3', 'Noor Model School', 'Nilore'),
      S('s-4', 'GB Public School', 'Gilgit-Baltistan', { district: 'Skardu' }),
      S('s-5', 'GB Girls School', 'Gilgit-Baltistan', { district: 'Hunza' }),
      S('s-6', 'TEST SCHOOL', 'Nilore', { is_probable_test: true }),
      S('s-7', 'Closed School', 'Nilore', { is_active: false }),
      S('s-8', 'Old Copy', 'Nilore', { merged_into_id: 's-3' }),
      S('s-9', 'No Sector School', null),
      S('s-10', 'NFE - BECS', null, { school_type: 'nfe', emis: '980001' }),
    ],
    users: [{ id: 'u-1', is_test_user: false }],
  });
  Create._resetCache(); Search._resetCache();
});

describe('areas', () => {
  test('one entry per sector, and per district for Gilgit-Baltistan; never a test, inactive, sector-less or NFE stand-in row', async () => {
    const areas = await Create.listAreas();
    expect(areas.map((a) => a.title)).toEqual(['GB · Hunza', 'GB · Skardu', 'Nilore', 'Tarnol', 'Urban-II']);
    const gb = areas.find((a) => a.title === 'GB · Skardu');
    expect(gb).toMatchObject({ region: 'Gilgit-Baltistan', district: 'Skardu' });
  });
  test('every title fits a Flow dropdown option (30 characters)', async () => {
    for (const a of await Create.listAreas()) expect([...a.title].length).toBeLessThanOrEqual(30);
  });
  test('an id from the phone is looked up, never trusted', async () => {
    const areas = await Create.listAreas();
    expect(await Create.areaById(areas[2].id)).toMatchObject({ title: 'Nilore' });
    expect(await Create.areaById('r:Nowhere')).toBeNull();
    expect(await Create.areaById('')).toBeNull();
    expect(await Create.areaById(undefined)).toBeNull();
  });
});

describe('checking what she typed', () => {
  test.each([['', 'name'], ['ab', 'name'], ['   ', 'name'], ['12345', 'name'], ['x'.repeat(81), 'name']])('name %p → %s', (name, field) => {
    expect(Create.validate({ name, emis: '', nfe: 'no' })).toMatchObject({ ok: false, field });
  });
  test('name is trimmed, spaces collapsed, control characters dropped', () => {
    expect(Create.validate({ name: '  Noor \u0000  Community\tSchool ', emis: '', nfe: 'no' })).toMatchObject({ ok: true, name: 'Noor Community School' });
  });
  test('EMIS is optional; spaces and a # are dropped; fewer than 3 digits or letters is an error', () => {
    expect(Create.validate({ name: 'Noor School', emis: '', nfe: 'no' })).toMatchObject({ ok: true, emis: null });
    expect(Create.validate({ name: 'Noor School', emis: ' #5550 01 ', nfe: 'no' })).toMatchObject({ ok: true, emis: '555001' });
    expect(Create.validate({ name: 'Noor School', emis: '12', nfe: 'no' })).toMatchObject({ ok: false, field: 'emis' });
    expect(Create.validate({ name: 'Noor School', emis: 'abc', nfe: 'no' })).toMatchObject({ ok: false, field: 'emis' });
  });
  test('the NFE answer becomes the school type; not sure is unknown; anything else is refused', () => {
    expect(Create.validate({ name: 'Noor School', nfe: 'yes' }).schoolType).toBe('nfe');
    expect(Create.validate({ name: 'Noor School', nfe: 'no' }).schoolType).toBe('formal');
    expect(Create.validate({ name: 'Noor School', nfe: 'not_sure' }).schoolType).toBeNull();
    expect(Create.validate({ name: 'Noor School', nfe: 'maybe' })).toMatchObject({ ok: false, field: 'nfe' });
    expect(Create.validate({ name: 'Noor School' })).toMatchObject({ ok: false, field: 'nfe' });
  });
  test('names that read as test schools are flagged', () => {
    for (const n of ['Test School', 'demo school nilore', 'ZZ school', 'Sample School 2']) expect(Create.looksLikeTest(n)).toBe(true);
    for (const n of ['Noor Community School', 'Contest Hall School', 'Latest Model School']) expect(Create.looksLikeTest(n)).toBe(false);
  });
});

describe('the duplicate gate reads fresh rows', () => {
  const nilore = { id: 'r:Nilore', title: 'Nilore', region: 'Nilore', district: null };
  test('a school another teacher added a second ago is found, with no cache reset', async () => {
    await Search.searchSchools('noor');                               // fills the search cache
    mockDb.rows('schools').push(S('s-new', 'Noor Community School', 'Nilore', { source_system: 'teacher_created', created_by_user_id: 'u-9' }));
    const r = await Create.checkDuplicate({ name: 'Noor Comunity School', emis: '', area: nilore });
    expect(r).toMatchObject({ kind: 'similar', school: { id: 's-new' } });
  });
  test('only the same area is compared by name', async () => {
    const r = await Create.checkDuplicate({ name: 'Noor Model School', emis: '', area: { id: 'r:Tarnol', region: 'Tarnol', district: null } });
    expect(r.kind).toBe('none');
  });
  test('the same EMIS is a hard stop in any area', async () => {
    const r = await Create.checkDuplicate({ name: 'Totally Different Name', emis: '424', area: nilore });
    expect(r).toMatchObject({ kind: 'emis', school: { id: 's-1' } });
  });
  test('test, inactive and merged rows are not offered', async () => {
    expect((await Create.checkDuplicate({ name: 'Test School', emis: '', area: nilore })).kind).toBe('none');
    expect((await Create.checkDuplicate({ name: 'Closed School', emis: '', area: nilore })).kind).toBe('none');
    expect((await Create.checkDuplicate({ name: 'Old Copy', emis: '', area: nilore })).kind).toBe('none');
  });
});

describe('creating the row', () => {
  const nilore = { id: 'r:Nilore', title: 'Nilore', region: 'Nilore', district: null };
  const input = (o = {}) => ({ user: USER, name: 'Noor Community School', emis: '', nfe: 'yes', area: nilore, ...o });

  test('writes the school with its sector, type, author and provenance', async () => {
    const r = await Create.createSchool(input({ emis: '555001' }));
    expect(r.ok).toBe(true);
    expect(mockDb.rows('schools').find((x) => x.name === 'Noor Community School')).toMatchObject({
      region: 'Nilore', emis: '555001', school_type: 'nfe', source_system: 'teacher_created', is_active: true,
      is_probable_test: false, created_by_user_id: 'u-1', possible_duplicate_of: null,
    });
    expect(r.school).toMatchObject({ name: 'Noor Community School', region: 'Nilore' });
  });
  test('a Gilgit-Baltistan school carries its district', async () => {
    const r = await Create.createSchool(input({ name: 'Hunza Valley School', area: { id: 'd:Hunza', region: 'Gilgit-Baltistan', district: 'Hunza' } }));
    expect(r.ok).toBe(true);
    expect(mockDb.rows('schools').find((x) => x.name === 'Hunza Valley School')).toMatchObject({ region: 'Gilgit-Baltistan', district: 'Hunza' });
  });
  test('a test user, or a test-looking name, makes a probable-test school', async () => {
    await Create.createSchool(input({ user: { id: 'u-2', is_test_user: true } }));
    expect(mockDb.rows('schools').find((x) => x.created_by_user_id === 'u-2').is_probable_test).toBe(true);
    await Create.createSchool(input({ name: 'Demo School' }));
    expect(mockDb.rows('schools').find((x) => x.name === 'Demo School').is_probable_test).toBe(true);
  });
  test('an overridden duplicate is kept and points at the school she was offered', async () => {
    await Create.createSchool(input({ name: 'Noor Comunity School', possibleDuplicateOf: 's-3' }));
    expect(mockDb.rows('schools').find((x) => x.name === 'Noor Comunity School').possible_duplicate_of).toBe('s-3');
  });
  test('a name already in that sector (the table has unique name+region) hands back the existing row, writes nothing', async () => {
    const r = await Create.createSchool(input({ name: 'Noor Model School' }));
    expect(r).toMatchObject({ ok: false, reason: 'exists', school: { id: 's-3' } });
    expect(mockDb.rows('schools').filter((x) => x.name === 'Noor Model School')).toHaveLength(1);
  });
  test('invalid input is refused before any write', async () => {
    const before = mockDb.rows('schools').length;
    expect(await Create.createSchool(input({ name: 'x' }))).toMatchObject({ ok: false, reason: 'invalid', field: 'name' });
    expect(await Create.createSchool(input({ area: null }))).toMatchObject({ ok: false, reason: 'invalid', field: 'area' });
    expect(mockDb.rows('schools')).toHaveLength(before);
  });
  test('the new school is searchable at once in this process', async () => {
    await Search.searchSchools('noor');
    await Create.createSchool(input());
    const hits = await Search.searchSchools('noor community');
    expect(hits.map((h) => h.name)).toContain('Noor Community School');
  });
  test('how many she has added is counted from the table', async () => {
    expect(await Create.countCreatedBy('u-1')).toBe(0);
    await Create.createSchool(input());
    expect(await Create.countCreatedBy('u-1')).toBe(1);
  });
});
