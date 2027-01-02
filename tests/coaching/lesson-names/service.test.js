'use strict';
/** The switch, the class list and the promises of namesOut. The rules themselves: hide.test.js. Made-up names only. */
const mockDb = { rows: {}, fail: {}, reads: [] };
jest.mock('../../../bot/shared/config/supabase', () => ({
  from(table) {
    const q = { table, where: {} };
    mockDb.reads.push(q);
    const c = {
      select() { return c; }, limit() { return c; },
      eq(col, v) { q.where[col] = v; return c; },
      in(col, v) { q.where[col] = v; return c; },
      then(ok, no) {
        const wanted = (r) => Object.entries(q.where).every(([col, v]) => !(col in r) || (Array.isArray(v) ? v.includes(r[col]) : r[col] === v));
        const answer = mockDb.fail[table] ? { data: null, error: { message: 'timeout' } } : { data: (mockDb.rows[table] || []).filter(wanted), error: null };
        return Promise.resolve(answer).then(ok, no);
      },
    };
    return c;
  },
}));
const mockLog = jest.fn();
jest.mock('../../../bot/shared/utils/logger', () => ({ logToFile: (...a) => mockLog(...a) }));
const Hide = require('../../../bot/shared/services/coaching/lesson-names/hide');
const { KEY, namesOut, _resetCache } = require('../../../bot/shared/services/coaching/lesson-names/service');

const LESSON = {
  transcript: '[00:05] Teacher (UR): وریشہ، آپ بتائیں۔ زرنین صاحبہ ماڈل سکول میں ہیں۔',
  language: 'ur', cost: 0.02, tokens: [], silences: [],
  diarization: { segments: [{ text: 'وریشہ، آپ بتائیں۔' }], speakers: [], confidence: 0.9 },
};
const SESSION = { id: 's-1', user_id: 't-1', observer_user_id: 'c-1' };
const setTo = (value) => { mockDb.rows.app_settings = value === undefined ? [] : [{ key: KEY, value }]; _resetCache(); };
const people = ['users', 'schools', 'class_teachers', 'class_enrollments', 'student_lists', 'students'];
const read = () => mockDb.reads.map((q) => q.table).filter((t) => people.includes(t));
const errors = () => mockLog.mock.calls.filter((c) => c[2] === 'error');

beforeEach(() => {
  mockLog.mockClear();
  mockDb.fail = {};
  mockDb.reads = [];
  mockDb.rows = {
    users: [{ id: 't-1', name: 'Zarneen Testwala', school_id: 'sch-1', school_name: null }, { id: 'c-1', name: 'Mehrosh Testwala', school_id: null, school_name: null }],
    schools: [{ id: 'sch-1', name: 'IMS (I-V) Testabad' }],
    class_teachers: [{ class_id: 'cl-1', teacher_user_id: 't-1', is_active: true }, { class_id: 'cl-9', teacher_user_id: 't-1', is_active: false }],
    class_enrollments: [{ class_id: 'cl-1', students: { student_name: 'Warisha', student_name_urdu: null, father_name: null, father_name_urdu: null } }],
    student_lists: [], students: [],
  };
  setTo(true);
});
afterEach(() => jest.restoreAllMocks());

describe('off: the lesson is saved as today, and nobody is looked up', () => {
  test.each([['no row', undefined], ['false', false], ['"false"', 'false'], ['an empty list', []], ['a list without the teacher and the coach', ['t-2']]])('%s', async (_n, value) => {
    setTo(value);
    expect(await namesOut(LESSON, SESSION, 'lesson')).toBe(LESSON);
    expect(read()).toEqual([]);
    expect(errors()).toEqual([]);
  });
  test.each([['a number', 5], ['another word', 'yes'], ['an object', { teachers: ['t-1'] }]])('%s says nothing we know: off, and an error line', async (_n, value) => {
    setTo(value);
    expect(await namesOut(LESSON, SESSION, 'lesson')).toBe(LESSON);
    expect(errors()).toHaveLength(1);
  });
});

describe('on', () => {
  test.each([['true', true], ['"true"', 'true'], ['a list with the teacher', ['t-1']], ['a list with the coach', ['c-1']], ['a list written as text', '["t-1"]']])('%s', async (_n, value) => {
    setTo(value);
    const out = await namesOut(LESSON, SESSION, 'lesson');
    expect(out.transcript).toBe('[00:05] Teacher (UR): [name 1]، آپ بتائیں۔ [the teacher] صاحبہ ماڈل سکول میں ہیں۔');
    expect(out.diarization.segments[0].text).toBe('[name 1]، آپ بتائیں۔');
    expect(out).toMatchObject({ language: 'ur', cost: 0.02 });
    expect(LESSON.transcript).toContain('وریشہ');
  });
  test('the counts stay with the lesson, with the size of the class list', async () => {
    const out = await namesOut(LESSON, SESSION, 'lesson');
    expect(out.hidden).toEqual({ v: 1, names: 1, words: 2, kept: 0, children: 1 });
    expect(out.diarization.names_out).toEqual(out.hidden);
  });
  test('children on the older lists count too', async () => {
    mockDb.rows.class_teachers = [];
    mockDb.rows.student_lists = [{ id: 'l-1', user_id: 't-1' }];
    mockDb.rows.students = [{ list_id: 'l-1', student_name: 'Warisha' }];
    expect((await namesOut(LESSON, SESSION, 'lesson')).transcript).toContain('[name 1]، آپ');
  });
  test('a recording with no teacher on it yet: the person on the row is the coach', async () => {
    mockDb.rows.class_teachers[0].teacher_user_id = 'c-1';
    const out = await namesOut({ transcript: 'مہروش صاحبہ آئی ہیں۔' }, { id: 's-2', user_id: 'c-1', observer_user_id: 'c-1' }, 'lesson');
    expect(out.transcript).toBe('[the coach] صاحبہ آئی ہیں۔');
    expect(read()).not.toContain('class_teachers');
  });
  test('the log line has counts and ids, never a word of the lesson or a name', async () => {
    await namesOut(LESSON, SESSION, 'lesson');
    const said = JSON.stringify(mockLog.mock.calls);
    expect(said).toMatch(/"sessionId":"s-1".*"names":1/);
    expect(said).not.toMatch(/وریشہ|زرنین|Warisha|Zarneen|Mehrosh|Testabad|بتائیں/);
  });
});

describe('when something cannot be read', () => {
  test('the switch, never read before: off, with an error line', async () => {
    mockDb.fail.app_settings = true;
    expect(await namesOut(LESSON, SESSION, 'lesson')).toBe(LESSON);
    expect(errors()).toHaveLength(1);
  });
  test('the switch, read before: the last answer holds', async () => {
    await namesOut(LESSON, SESSION, 'lesson');
    mockDb.fail.app_settings = true;
    jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 10 * 60 * 1000);
    expect((await namesOut(LESSON, SESSION, 'lesson')).transcript).toContain('[name 1]');
  });
  test('the switch is read again for the next lesson after one failed read', async () => {
    mockDb.fail.app_settings = true;
    await namesOut(LESSON, SESSION, 'lesson');
    mockDb.fail = {};
    expect((await namesOut(LESSON, SESSION, 'lesson')).transcript).toContain('[name 1]');
  });
  test('the class list: cleaned with the other rules, and the lesson says the list was missing', async () => {
    mockDb.fail.class_enrollments = true;
    const out = await namesOut(LESSON, SESSION, 'lesson');
    expect(out.transcript).toContain('[the teacher]');
    expect(out.hidden.children).toBeNull();
    expect(errors()).toHaveLength(1);
  });
  test('the people: the children still go', async () => {
    mockDb.fail.users = true;
    const out = await namesOut(LESSON, SESSION, 'lesson');
    expect(out.transcript).toContain('[name 1]');
    expect(out.transcript).toContain('زرنین');
    expect(errors()).toHaveLength(1);
  });
  test('the rules break: the lesson is kept as it was, with an error line', async () => {
    jest.spyOn(Hide, 'hideNames').mockImplementation(() => { throw new Error('x وریشہ'); });
    expect(await namesOut(LESSON, SESSION, 'lesson')).toBe(LESSON);
    expect(errors()).toHaveLength(1);
    expect(JSON.stringify(mockLog.mock.calls)).not.toContain('وریشہ');
  });
  test.each([[null], [undefined], [{}], [{ transcript: '' }]])('nothing was heard (%j): handed back', async (heard) => {
    expect(await namesOut(heard, SESSION, 'lesson')).toBe(heard);
  });
});
