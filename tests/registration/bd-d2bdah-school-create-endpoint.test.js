/**
 * bd-d2bdah — the registration Flow v7 endpoint: add your own school, in the flow.
 *
 * What the operator decided (task 467, "get it built"): no mandatory EMIS gate (an area + a name search first, and
 * "my school isn't listed" up front), add the school in the flow (name, area, EMIS optional, NFE yes/no), a HARD
 * duplicate gate (similar name in the area, same EMIS anywhere; "is it one of these?"), teacher-created schools
 * flagged and shown as such. Everything behind the school_create_in_flow switch: off, or a v6 Flow, is today's form.
 */
const mockRedisStore = new Map();
jest.mock('../../bot/shared/services/cache/railway-redis.service', () => ({
  get: jest.fn(async (key) => {
    if (!mockRedisStore.has(key)) return null;
    const raw = mockRedisStore.get(key);
    try { return JSON.parse(raw); } catch { return raw; }
  }),
  set: jest.fn(async (key, value) => { mockRedisStore.set(key, typeof value === 'string' ? value : JSON.stringify(value)); return true; }),
}));
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn(), logError: jest.fn(), logWarn: jest.fn() }));
jest.mock('../../bot/shared/utils/language-cache', () => ({ setUserLanguage: jest.fn(async () => true) }));
jest.mock('../../bot/shared/services/whatsapp.service', () => ({ sendMessage: jest.fn(async () => ({ ok: true })), sendCtaUrl: jest.fn(async () => true) }));
jest.mock('../../bot/shared/services/identity/is-this-you', () => ({
  offer: jest.fn(async () => ({ ask: false })),
  settle: jest.fn(async ({ userId }) => ({ ownerId: userId, identity: 'none', why: null })),
  recordAnswer: jest.fn(),
}));
jest.mock('../../bot/shared/services/identity/identity-events', () => ({ checkWouldMatch: jest.fn(async () => {}) }));

const mockUsers = new Map();
const mockUpdates = [];
jest.mock('../../bot/shared/config/supabase', () => ({
  from: jest.fn((table) => {
    const q = {
      _id: null,
      select: () => q,
      eq: (col, val) => { if (col === 'id') q._id = val; return q; },
      maybeSingle: async () => ({ data: mockUsers.get(q._id) || null, error: null }),
      single: async () => ({ data: mockUsers.get(q._id) || null, error: null }),
      update: (cols) => ({
        eq: async (col, val) => { mockUpdates.push({ table, cols, id: val }); mockUsers.set(val, { ...(mockUsers.get(val) || {}), ...cols }); return { data: null, error: null }; },
      }),
    };
    return q;
  }),
}));

const mockFlags = { enabledFor: jest.fn(async () => true) };
jest.mock('../../bot/shared/services/schools/school-create.flags', () => ({ enabledFor: (...a) => mockFlags.enabledFor(...a) }));

const mockInvite = { hasJoin: jest.fn(async () => false) };
jest.mock('../../bot/shared/services/schools/school-invite.service', () => ({ hasJoin: (...a) => mockInvite.hasJoin(...a) }));

const mockSearch = {
  searchSchoolsInArea: jest.fn(async () => []),
  listSchoolsInArea: jest.fn(async () => []),
  findPickableSchool: jest.fn(async () => null),
};
jest.mock('../../bot/shared/services/schools/school-search.service', () => ({
  searchSchools: jest.fn(async () => []),
  searchSchoolsInArea: (...a) => mockSearch.searchSchoolsInArea(...a),
  listSchoolsInArea: (...a) => mockSearch.listSchoolsInArea(...a),
  findPickableSchool: (...a) => mockSearch.findPickableSchool(...a),
  _resetCache: jest.fn(),
}));

const mockCreate = {
  listAreas: jest.fn(),
  areaById: jest.fn(),
  checkDuplicate: jest.fn(async () => ({ kind: 'none' })),
  createSchool: jest.fn(),
};
jest.mock('../../bot/shared/services/schools/school-create.service', () => {
  const actual = jest.requireActual('../../bot/shared/services/schools/school-create.service');
  return {
    ...actual,
    listAreas: (...a) => mockCreate.listAreas(...a),
    areaById: (...a) => mockCreate.areaById(...a),
    checkDuplicate: (...a) => mockCreate.checkDuplicate(...a),
    createSchool: (...a) => mockCreate.createSchool(...a),
  };
});

const UID = '11111111-1111-4111-8111-111111111111';
const TOKEN = `${UID}:registration:1760000000000`;
const NILORE = { id: 'r:Nilore', title: 'Nilore', region: 'Nilore', district: null };
const TARNOL = { id: 'r:Tarnol', title: 'Tarnol', region: 'Tarnol', district: null };
const NOOR = { id: 'bbbbbbbb-0000-4000-8000-000000000001', name: 'Noor Community School', region: 'Nilore', district: null, emis: null, teacherCreated: false, schoolType: null };
const NOOR_BY_TEACHER = { ...NOOR, id: 'bbbbbbbb-0000-4000-8000-000000000002', name: 'Noor Model School', teacherCreated: true };
const NEW_SCHOOL = { id: 'cccccccc-0000-4000-8000-000000000001', name: 'Al Huda School', region: 'Nilore', district: null, emis: null };

let ep;
const wrote = (key) => mockUpdates.filter((u) => u.id === UID && Object.prototype.hasOwnProperty.call(u.cols, key)).map((u) => u.cols[key]);
const send = (screen, data) => ep.handleRegistrationDataExchange(UID, screen, data, TOKEN);
const first = (extra = {}) => send('PERSONAL_INFO', { full_name: 'Ayesha Siddiqa', language: 'en', form_rev: '7', ...extra });
const step2 = (extra = {}) => send('ROLE_SCHOOL', { role: 'teacher', school_query: 'noor', area: 'r:Nilore', not_listed: false, form_rev: '7', ...extra });

beforeEach(() => {
  jest.clearAllMocks();
  mockRedisStore.clear(); mockUsers.clear(); mockUpdates.length = 0;
  mockUsers.set(UID, { id: UID, name: null, role: 'teacher', preferred_language: 'en', language_locked: false, school_id: null, organization: null, phone_number: '920000000001', is_test_user: false, grades_taught: null, subjects_taught: null });
  mockFlags.enabledFor.mockImplementation(async () => true);
  mockInvite.hasJoin.mockImplementation(async () => false);
  require('../../bot/shared/services/identity/is-this-you').offer.mockImplementation(async () => ({ ask: false }));
  mockSearch.searchSchoolsInArea.mockImplementation(async () => [NOOR, NOOR_BY_TEACHER]);
  mockSearch.listSchoolsInArea.mockImplementation(async () => [NOOR, NOOR_BY_TEACHER]);
  mockSearch.findPickableSchool.mockImplementation(async (id) => [NOOR, NOOR_BY_TEACHER, NEW_SCHOOL].find((s) => s.id === id) || null);
  mockCreate.listAreas.mockImplementation(async () => [NILORE, TARNOL]);
  mockCreate.areaById.mockImplementation(async (id) => [NILORE, TARNOL].find((a) => a.id === id) || null);
  mockCreate.checkDuplicate.mockImplementation(async () => ({ kind: 'none' }));
  mockCreate.createSchool.mockImplementation(async () => ({ ok: true, school: NEW_SCHOOL }));
  ep = require('../../bot/shared/routes/registration-endpoint');
});

describe('the first screens: the v7 keys appear only when the switch is on for her phone', () => {
  test('switch on + v7 form → ROLE_SCHOOL shows the area, requires it, and the name box is optional', async () => {
    const r = await first();
    expect(r.screen).toBe('ROLE_SCHOOL');
    expect(r.data).toMatchObject({ show_area: true, area_required: true, query_required: false });
    expect(r.data.areas.map((a) => a.id)).toEqual(['r:Nilore', 'r:Tarnol']);
    expect(r.data.t_area_label).toBeTruthy();
    expect(r.data.t_not_listed).toBeTruthy();
    expect(mockFlags.enabledFor).toHaveBeenCalledWith('920000000001');
  });

  test('switch off + v7 form → no area, the name box required: today\'s behaviour', async () => {
    mockFlags.enabledFor.mockImplementation(async () => false);
    const r = await first();
    expect(r.data).toMatchObject({ show_area: false, area_required: false, query_required: true });
    expect(r.data.areas.length).toBeGreaterThan(0);          // a Dropdown needs a non-empty source even when hidden
    expect(mockCreate.listAreas).not.toHaveBeenCalled();
  });

  test('a v6 form (no form_rev) gets none of the v7 keys', async () => {
    const r = await first({ form_rev: undefined });
    for (const k of ['show_area', 'area_required', 'query_required', 'areas', 't_area_label', 't_not_listed']) expect(r.data).not.toHaveProperty(k);
  });

  test('a reading that throws is the switch off, never a crash', async () => {
    mockFlags.enabledFor.mockImplementation(async () => { throw new Error('boom'); });
    const r = await first();
    expect(r.screen).toBe('ROLE_SCHOOL');
    expect(r.data.show_area).toBe(false);
  });
});

describe('ROLE_SCHOOL: search by name inside her area first, "not listed" up front', () => {
  test('name + area → SCHOOL_PICK of that area\'s matches, with "all schools in {area}" and "add my school"', async () => {
    await first();
    const r = await step2();
    expect(mockSearch.searchSchoolsInArea).toHaveBeenCalledWith('noor', expect.objectContaining({ area: expect.objectContaining({ region: 'Nilore' }) }));
    expect(r.screen).toBe('SCHOOL_PICK');
    const ids = r.data.schools.map((s) => s.id);
    expect(ids).toEqual([NOOR.id, NOOR_BY_TEACHER.id, 'browse', 'add']);
    const tagged = r.data.schools.find((s) => s.id === NOOR_BY_TEACHER.id);
    expect(tagged.description).toMatch(/added by a teacher/);
    expect(r.data.schools.find((s) => s.id === NOOR.id).description).not.toMatch(/added by a teacher/);
    expect(r.data.schools.find((s) => s.id === 'browse').title).toMatch(/Nilore/);
  });

  test('ticking "my school isn\'t listed" goes straight to ADD_SCHOOL, area and name carried over', async () => {
    await first();
    const r = await step2({ not_listed: true });
    expect(r.screen).toBe('ADD_SCHOOL');
    expect(r.data.init_area).toBe('r:Nilore');
    expect(r.data.init_name).toBe('noor');
    expect(r.data.areas.map((a) => a.id)).toEqual(['r:Nilore', 'r:Tarnol']);
    expect(r.data.nfe_options.map((o) => o.id)).toEqual(['yes', 'no', 'not_sure']);
    expect(mockSearch.searchSchoolsInArea).not.toHaveBeenCalled();
  });

  test('no name and not ticked → every school in her area to browse, never an error screen', async () => {
    await first();
    const r = await step2({ school_query: '' });
    expect(r.screen).toBe('BROWSE_SCHOOLS');
    expect(r.data.schools.map((s) => s.id)).toEqual([NOOR.id, NOOR_BY_TEACHER.id, 'add']);
  });

  test('a name with no match in the area → SCHOOL_PICK that still offers browse and add', async () => {
    mockSearch.searchSchoolsInArea.mockImplementation(async () => []);
    await first();
    const r = await step2({ school_query: 'zzzz' });
    expect(r.screen).toBe('SCHOOL_PICK');
    expect(r.data.schools.map((s) => s.id)).toEqual(['browse', 'add']);
  });

  test('an area id the phone made up is refused: ADD/search never run against it', async () => {
    await first();
    const r = await step2({ area: 'r:Nowhere' });
    expect(r.screen).toBe('TEACHING');
    expect(mockSearch.searchSchoolsInArea).not.toHaveBeenCalled();
  });

  test('switch off + v7 form: a ticked box is ignored and it searches as v6 does', async () => {
    mockFlags.enabledFor.mockImplementation(async () => false);
    await first();
    const r = await step2({ not_listed: true, area: '' });
    expect(r.screen).toBe('SCHOOL_PICK');
    expect(r.data.schools.map((s) => s.id)).not.toContain('add');
    expect(mockSearch.searchSchoolsInArea).not.toHaveBeenCalled();
  });
});

describe('SCHOOL_PICK / BROWSE_SCHOOLS answers', () => {
  test('a real school is written to her row with its sector, then TEACHING', async () => {
    await first(); await step2();
    const r = await send('SCHOOL_PICK', { school_id: NOOR.id, form_rev: '7' });
    expect(wrote('school_id')).toContain(NOOR.id);
    expect(wrote('region')).toContain('Nilore');
    expect(r.screen).toBe('TEACHING');
  });

  test('"browse" opens the area\'s full list; "add" opens ADD_SCHOOL', async () => {
    await first(); await step2();
    const b = await send('SCHOOL_PICK', { school_id: 'browse', form_rev: '7' });
    expect(b.screen).toBe('BROWSE_SCHOOLS');
    expect(b.data.t_heading).toMatch(/Nilore/);
    const a = await send('SCHOOL_PICK', { school_id: 'add', form_rev: '7' });
    expect(a.screen).toBe('ADD_SCHOOL');
    expect(a.data.init_area).toBe('r:Nilore');
  });

  test('BROWSE_SCHOOLS: pick one → TEACHING; "add" → ADD_SCHOOL', async () => {
    await first(); await step2({ school_query: '' });
    const a = await send('BROWSE_SCHOOLS', { school_id: 'add', form_rev: '7' });
    expect(a.screen).toBe('ADD_SCHOOL');
    const p = await send('BROWSE_SCHOOLS', { school_id: NOOR_BY_TEACHER.id, form_rev: '7' });
    expect(p.screen).toBe('TEACHING');
    expect(wrote('school_id')).toContain(NOOR_BY_TEACHER.id);
  });

  test('a school-less answer still finishes without one ("none" from a v6 form)', async () => {
    mockFlags.enabledFor.mockImplementation(async () => false);
    await first(); await step2({ area: '' });
    const r = await send('SCHOOL_PICK', { school_id: 'none', form_rev: '7' });
    expect(r.screen).toBe('TEACHING');
    expect(wrote('school_id')).toEqual([]);
  });

  test('form_rev 6 and 7 both open the "is this you?" step', async () => {
    const ItU = require('../../bot/shared/services/identity/is-this-you');
    ItU.offer.mockImplementation(async () => ({ ask: true, state: 'unused', candidate: { id: 'x', last2: '47' } }));
    await first(); await step2();
    expect((await send('SCHOOL_PICK', { school_id: NOOR.id, form_rev: '7' })).screen).toBe('IS_THIS_YOU');
    expect((await send('SCHOOL_PICK', { school_id: NOOR.id, form_rev: '6' })).screen).toBe('IS_THIS_YOU');
    expect((await send('SCHOOL_PICK', { school_id: NOOR.id })).screen).toBe('TEACHING');
  });
});

describe('ADD_SCHOOL: the hard duplicate gate, then create', () => {
  const add = (extra = {}) => send('ADD_SCHOOL', { school_name: 'Al Huda School', area: 'r:Nilore', emis: '', nfe: 'no', form_rev: '7', ...extra });

  test('a TEST number is gated, searched and shown the schools other test numbers added; a real teacher is not', async () => {
    await first(); await step2({ not_listed: true });
    await add();
    expect(mockCreate.checkDuplicate.mock.calls.pop()[0]).toMatchObject({ includeTest: false });

    mockUsers.set(UID, { ...mockUsers.get(UID), is_test_user: true });
    mockRedisStore.clear();
    await first(); await step2({ not_listed: true });
    await add();
    expect(mockCreate.checkDuplicate.mock.calls.pop()[0]).toMatchObject({ includeTest: true });
    await send('ROLE_SCHOOL', { role: 'teacher', school_query: 'noor', area: 'r:Nilore', not_listed: false, form_rev: '7' });
    expect(mockSearch.searchSchoolsInArea.mock.calls.pop()[1]).toMatchObject({ includeTest: true });
    await send('SCHOOL_PICK', { school_id: NOOR.id, form_rev: '7' });
    expect(mockSearch.findPickableSchool.mock.calls.pop()[1]).toMatchObject({ includeTest: true });
  });

  test('no duplicate → the school is created (author, type, no flag), written to her row, then TEACHING', async () => {
    await first(); await step2({ not_listed: true });
    const r = await add({ nfe: 'yes' });
    expect(mockCreate.checkDuplicate).toHaveBeenCalledWith(expect.objectContaining({ name: 'Al Huda School', area: expect.objectContaining({ region: 'Nilore' }) }));
    expect(mockCreate.createSchool).toHaveBeenCalledWith(expect.objectContaining({
      name: 'Al Huda School', nfe: 'yes', area: expect.objectContaining({ id: 'r:Nilore' }), user: expect.objectContaining({ id: UID }), possibleDuplicateOf: null,
    }));
    expect(wrote('school_id')).toContain(NEW_SCHOOL.id);
    expect(wrote('region')).toContain('Nilore');
    expect(r.screen).toBe('TEACHING');
  });

  test('a similar school in the area → DUP_CHECK, and NOTHING is created yet', async () => {
    mockCreate.checkDuplicate.mockImplementation(async () => ({ kind: 'similar', school: NOOR_BY_TEACHER }));
    await first(); await step2({ not_listed: true });
    const r = await add({ school_name: 'Noor Modle Scool' });
    expect(r.screen).toBe('DUP_CHECK');
    expect(r.data.t_body).toMatch(/Noor Modle Scool/);
    expect(r.data.t_body).toMatch(/Noor Model School/);
    expect(r.data.t_body).toMatch(/added by a teacher/);
    expect(r.data.dup_options.map((o) => o.id)).toEqual(['same', 'different']);
    expect(mockCreate.createSchool).not.toHaveBeenCalled();
  });

  test('the same EMIS as a school anywhere → DUP_CHECK about that EMIS', async () => {
    mockCreate.checkDuplicate.mockImplementation(async () => ({ kind: 'emis', school: NOOR }));
    await first(); await step2({ not_listed: true });
    const r = await add({ emis: '12345' });
    expect(r.screen).toBe('DUP_CHECK');
    expect(r.data.t_body).toMatch(/EMIS/);
    expect(r.data.dup_options[1].title).toMatch(/wrong EMIS/i);
    expect(mockCreate.createSchool).not.toHaveBeenCalled();
  });

  test('DUP_CHECK "same" joins the existing school and creates nothing', async () => {
    mockCreate.checkDuplicate.mockImplementation(async () => ({ kind: 'similar', school: NOOR_BY_TEACHER }));
    await first(); await step2({ not_listed: true }); await add();
    const r = await send('DUP_CHECK', { dup_choice: 'same', form_rev: '7' });
    expect(r.screen).toBe('TEACHING');
    expect(wrote('school_id')).toContain(NOOR_BY_TEACHER.id);
    expect(mockCreate.createSchool).not.toHaveBeenCalled();
  });

  test('DUP_CHECK "different" creates it, flagged as a possible copy of the one shown', async () => {
    mockCreate.checkDuplicate.mockImplementation(async () => ({ kind: 'similar', school: NOOR_BY_TEACHER }));
    await first(); await step2({ not_listed: true }); await add({ emis: '777' });
    const r = await send('DUP_CHECK', { dup_choice: 'different', form_rev: '7' });
    expect(r.screen).toBe('TEACHING');
    expect(mockCreate.createSchool).toHaveBeenCalledWith(expect.objectContaining({ possibleDuplicateOf: NOOR_BY_TEACHER.id, emis: '777' }));
    expect(wrote('school_id')).toContain(NEW_SCHOOL.id);
  });

  test('EMIS clash + "I typed the wrong EMIS" creates the school WITHOUT that EMIS, flagged', async () => {
    mockCreate.checkDuplicate.mockImplementation(async () => ({ kind: 'emis', school: NOOR }));
    await first(); await step2({ not_listed: true }); await add({ emis: '12345' });
    await send('DUP_CHECK', { dup_choice: 'different', form_rev: '7' });
    const call = mockCreate.createSchool.mock.calls[0][0];
    expect(call.emis).toBeFalsy();
    expect(call.possibleDuplicateOf).toBe(NOOR.id);
  });

  test('an invalid EMIS is dropped, not an error: the school is still added', async () => {
    await first(); await step2({ not_listed: true });
    await add({ emis: 'abc' });
    expect(mockCreate.checkDuplicate.mock.calls[0][0].emis).toBeFalsy();
    expect(mockCreate.createSchool.mock.calls[0][0].emis).toBeFalsy();
  });

  test('fail open: the gate cannot read the table → she finishes without a school, nothing created', async () => {
    mockCreate.checkDuplicate.mockImplementation(async () => { throw new Error('db down'); });
    await first(); await step2({ not_listed: true });
    const r = await add();
    expect(r.screen).toBe('TEACHING');
    expect(mockCreate.createSchool).not.toHaveBeenCalled();
    expect(wrote('school_id')).toEqual([]);
  });

  test('fail open: the insert fails → TEACHING school-less; "exists" (a race) joins the row that won', async () => {
    mockCreate.createSchool.mockImplementation(async () => ({ ok: false, reason: 'error' }));
    await first(); await step2({ not_listed: true });
    expect((await add()).screen).toBe('TEACHING');
    expect(wrote('school_id')).toEqual([]);
    mockCreate.createSchool.mockImplementation(async () => ({ ok: false, reason: 'exists', school: { ...NEW_SCHOOL, id: 'dddddddd-0000-4000-8000-000000000001' } }));
    await first(); await step2({ not_listed: true });
    await add();
    expect(wrote('school_id')).toContain('dddddddd-0000-4000-8000-000000000001');
  });

  test('the switch off means ADD_SCHOOL never creates, even if a phone posts to it', async () => {
    mockFlags.enabledFor.mockImplementation(async () => false);
    await first();
    const r = await add();
    expect(r.screen).toBe('TEACHING');
    expect(mockCreate.createSchool).not.toHaveBeenCalled();
  });
});

describe('Finish after a school was created', () => {
  test('SUCCESS says school_linked yes, remembers who created it, and a v7 Finish is read like a v6 one', async () => {
    await first(); await step2({ not_listed: true });
    await send('ADD_SCHOOL', { school_name: 'Al Huda School', area: 'r:Nilore', emis: '', nfe: 'no', form_rev: '7' });
    const r = await send('TEACHING', { grade: ['grade_3'], subjects: [], form_rev: '7' });
    expect(r.screen).toBe('SUCCESS');
    expect(r.data.extension_message_response.params).toMatchObject({ school_linked: 'yes', identity: 'none', created_school_id: NEW_SCHOOL.id });
    expect(require('../../bot/shared/services/identity/is-this-you').settle).toHaveBeenCalled();
  });

  test('a Finish that created no school carries no created_school_id', async () => {
    mockFlags.enabledFor.mockImplementation(async () => false);
    await first();
    const r = await send('TEACHING', { grade: [], subjects: [], form_rev: '7' });
    expect(r.data.extension_message_response.params).not.toHaveProperty('created_school_id');
  });
});

describe('a colleague who joined from an invite', () => {
  const JOINED_SCHOOL = { ...NEW_SCHOOL, id: 'eeeeeeee-0000-4000-8000-000000000001' };

  test('her school is already on her row, so PERSONAL_INFO goes straight to her classes', async () => {
    mockUsers.set(UID, { ...mockUsers.get(UID), school_id: JOINED_SCHOOL.id, region: 'Nilore' });
    mockInvite.hasJoin.mockImplementation(async () => true);
    const r = await first();
    expect(r.screen).toBe('TEACHING');
    expect(mockInvite.hasJoin).toHaveBeenCalledWith(UID);
    expect(wrote('name')).toContain('Ayesha Siddiqa');                 // her name is still saved
    // and Finish counts her school as linked
    const done = await send('TEACHING', { grade: ['grade_3'], subjects: [], form_rev: '7' });
    expect(done.data.extension_message_response.params.school_linked).toBe('yes');
    expect(done.data.extension_message_response.params).not.toHaveProperty('created_school_id');   // she did not create it
  });

  test('a joiner with a school but no join on record, a v6 form, or the switch off: the school screens as before', async () => {
    mockUsers.set(UID, { ...mockUsers.get(UID), school_id: JOINED_SCHOOL.id });
    expect((await first()).screen).toBe('ROLE_SCHOOL');                // hasJoin false
    mockInvite.hasJoin.mockImplementation(async () => true);
    expect((await first({ form_rev: undefined })).screen).toBe('ROLE_SCHOOL');
    mockFlags.enabledFor.mockImplementation(async () => false);
    expect((await first()).screen).toBe('ROLE_SCHOOL');
  });
});

describe('copy', () => {
  test('every new screen has copy in English and Urdu', () => {
    for (const lang of ['en', 'ur']) {
      for (const screen of ['ADD_SCHOOL', 'DUP_CHECK', 'BROWSE_SCHOOLS']) {
        const c = ep.screenCopy(screen, lang, { area: 'Nilore', typed: 'x', school: 'y', kind: 'similar', teacherCreated: true });
        expect(Object.keys(c).length).toBeGreaterThan(3);
        for (const v of Object.values(c)) if (typeof v === 'string') expect(v.length).toBeGreaterThan(0);
      }
    }
  });
});
