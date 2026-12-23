/**
 * bd-ehz254.60 — a pupil name too long for the register must be refused up front, with a reason.
 *
 * NIETE prod, 22 Dec 2026 12:51Z: a grade 11 teacher's add-pupils save had one "name" over 200
 * letters (students.student_name is varchar(200)). The insert failed, addStudents answered
 * insert_failed, and the portal said "Could not add the students. Please try again." Trying
 * again could never work. The service now refuses any name over MAX_NAME_LENGTH (the same cap
 * renameStudent uses) before writing anything, the bot answers 400 name_too_long, and the
 * portal tells her to put one child on each line.
 */

require('../fixtures/portal-auth-live').installLivePortalAccounts();

const { createFakeSupabase } = require('../fixtures/fake-supabase');

const CLASS_ID = 'class-1';
const TEACHER = 'teacher-1';
const LONG = 'Ali Ahmed Bilal Khan Sana Fatima '.repeat(8).trim(); // ~260 letters: a line of many names

describe('ClassService.addStudents with a name too long for the register', () => {
  let mockDb;
  let svc;
  beforeEach(() => {
    jest.resetModules();
    mockDb = createFakeSupabase({
      classes: [{ id: CLASS_ID, is_active: true }],
      class_teachers: [{ id: 'ct-1', class_id: CLASS_ID, teacher_user_id: TEACHER, is_class_teacher: true, is_active: true }],
      student_lists: [{ id: 'list-1', user_id: TEACHER, class_id: CLASS_ID, is_active: true }],
      students: [],
      class_enrollments: [],
    });
    jest.doMock('../../bot/shared/config/supabase', () => ({ from: (...a) => mockDb.from(...a) }));
    jest.doMock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn() }));
    svc = require('../../bot/shared/services/classes/class.service');
  });
  afterEach(() => jest.resetModules());

  test.each([
    ['the portal rows', { names: ['Bano Testwala', LONG] }],
    ['a pasted block', { rawText: `Bano Testwala\n${LONG}` }],
  ])('%s: refused as name_too_long and nothing is written', async (_label, input) => {
    const res = await svc.addStudents({ classId: CLASS_ID, teacherUserId: TEACHER, ...input });
    expect(res.error).toBe('name_too_long');
    expect(res.tooLong).toBe(1);
    expect(mockDb._tables.students).toEqual([]);
    expect(mockDb._tables.class_enrollments).toEqual([]);
  });

  test('a name at the cap is still added', async () => {
    const res = await svc.addStudents({ classId: CLASS_ID, teacherUserId: TEACHER, names: ['A'.repeat(100)] });
    expect(res.error).toBeUndefined();
    expect(res.added).toBe(1);
  });
});

describe('bot POST /api/internal/classes/students/add', () => {
  const KEY = 'shared-secret-key';
  let router;
  let addStudents;
  async function call(body) {
    const layer = router.stack.find((l) => l.route && l.route.methods.post && l.route.path === '/classes/students/add');
    const stack = layer.route.stack.map((s) => s.handle);
    const req = { headers: { 'x-api-key': KEY }, body, ip: '127.0.0.1', method: 'POST', path: '/classes/students/add' };
    let statusCode = 200; let payload = null;
    const res = { status(c) { statusCode = c; return this; }, json(b) { payload = b; return this; } };
    let advanced = true;
    for (const h of stack) {
      if (!advanced) break;
      advanced = false;
      // eslint-disable-next-line no-await-in-loop
      await new Promise((resolve) => {
        const m = h(req, res, () => { advanced = true; resolve(); });
        if (m && typeof m.then === 'function') m.then(() => resolve(), () => resolve());
        else if (!advanced) resolve();
      });
    }
    return { statusCode, payload };
  }
  beforeEach(() => {
    jest.resetModules();
    process.env.INTERNAL_API_KEY = KEY;
    addStudents = jest.fn();
    jest.doMock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn(), logError: jest.fn() }));
    jest.doMock('../../bot/shared/services/classes/class.service', () => ({ addStudents }));
    router = require('../../bot/shared/routes/internal-api.routes');
  });
  afterEach(() => { delete process.env.INTERNAL_API_KEY; jest.resetModules(); });

  test('name_too_long is a 400 that says so, not a 502', async () => {
    addStudents.mockResolvedValue({ error: 'name_too_long', tooLong: 1 });
    const { statusCode, payload } = await call({ userId: 't1', classId: 'c1', names: ['x'] });
    expect(statusCode).toBe(400);
    expect(payload).toEqual({ success: false, error: 'name_too_long', tooLong: 1 });
  });
});

describe('portal POST /classes/:classId/students', () => {
  const { setup, invoke } = require('../dashboard/portal-proxy-harness');
  let axios;
  beforeEach(() => { jest.resetModules(); ({ axios } = setup()); });
  afterEach(() => jest.resetModules());

  test('a too-long name tells her to put one child on each line (400), not "try again"', async () => {
    axios.post.mockResolvedValueOnce({ status: 400, data: { success: false, error: 'name_too_long', tooLong: 1 } });
    const { statusCode, payload } = await invoke('post', '/classes/:classId/students', {
      params: { classId: 'c1' }, body: { names: ['x'] },
    });
    expect(statusCode).toBe(400);
    expect(payload.success).toBe(false);
    expect(payload.code).toBe('name_too_long');
    expect(payload.error).toMatch(/one child on each line/i);
    expect(payload.error).not.toMatch(/try again/i);
  });
});
