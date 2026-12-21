/**
 * Marking a quick check on the phone (training_quiz_phone_marking).
 *
 * On a weak signal a quick check waited on the server for every question. With this switch on for her,
 * POST …/quiz-attempts/start also sends each served question's KEY (its canonical value, or a sorted
 * comma-joined set for a pick-all question), so the page can mark an answer at once and send it in the
 * background. The switch decides, read for the SESSION user, and it fails closed: no row, a malformed value,
 * a list without her, all send no key. Whatever the page shows, POST …/answer still marks every answer itself
 * with the bot's rule, so the stored verdict never comes from the phone.
 */

// Not a suite about the sign-in account check: every session user reads as live (tests/fixtures/portal-auth-live.js).
require('../fixtures/portal-auth-live').installLivePortalAccounts();

const { createMemorySupabase } = require('../fixtures/memory-supabase');

const USER = 'user-1';
const OTHER = 'user-2';
const MODULE = 42;

let db;

/** The memory fake has no upsert; teacher_training_progress needs one (unique user_id+module_id). */
function withUpsert(fake) {
  const from = fake.from.getMockImplementation();
  fake.from.mockImplementation((table) => {
    const chain = from(table);
    chain.upsert = (row, opts) => {
      const keys = String((opts && opts.onConflict) || 'id').split(',').map((k) => k.trim());
      const rows = fake.tables[table] || (fake.tables[table] = []);
      const hit = rows.find((r) => keys.every((k) => r[k] === row[k]));
      if (hit) Object.assign(hit, row); else rows.push({ id: `${table}-up-${rows.length + 1}`, ...row });
      const out = { data: [row], error: null };
      const c = { select: () => c, single: async () => ({ data: row, error: null }), then: (res, rej) => Promise.resolve(out).then(res, rej) };
      return c;
    };
    return chain;
  });
  return fake;
}

function seed({ moduleQuizStrategy = null, sameBloom = false, phoneMarking } = {}) {
  const ts = {
    training_modules: { rows: [{ id: MODULE, course_id: 7, title: 'Restorative Practices', is_active: true, order_index: 0 }] },
    training_courses: { rows: [{ id: 7, level_id: 1, title: 'Course', order_index: 0, is_active: true }] },
    training_levels: { rows: [{ id: 1, name: 'Skilled Practitioner', order_index: 0, is_active: true }] },
    training_questions: {
      rows: [
        { id: 101, training_module_id: MODULE, question_text: 'Q1', options: ['a', 'b', 'c'], correct_option: '2', order_index: 0, is_active: true, bloom_level: 'remember' },
        { id: 102, training_module_id: MODULE, question_text: 'Q2', options: [{ text: 'x' }, { text: 'y' }], correct_option: '1', order_index: 1, is_active: true, bloom_level: 'understand' },
        { id: 103, training_module_id: MODULE, question_text: 'Q3', options: ['p', 'q', 'r'], correct_option: '1,3', order_index: 2, is_active: true, bloom_level: 'apply' },
      ],
    },
    teacher_training_assignments: { rows: [{ program_id: 'prog-1', user_id: USER, is_active: true }, { program_id: 'prog-1', user_id: OTHER, is_active: true }] },
    training_assessment_attempts: { rows: [] },
    training_assessment_answers: { rows: [] },
    teacher_training_progress: { rows: [] },
    training_grand_quizzes: { rows: [] },
    app_settings: { rows: phoneMarking === undefined ? [] : [{ key: 'training_quiz_phone_marking', value: phoneMarking }] },
  };
  if (sameBloom) for (const q of ts.training_questions.rows) q.bloom_level = 'remember';
  require('../fixtures/delegate-training-to-bot').seedProgramScope(ts);
  if (moduleQuizStrategy) for (const v of ts.training_vendors.rows) v.module_quiz_strategy = moduleQuizStrategy;
  const plain = {};
  for (const [t, v] of Object.entries(ts)) plain[t] = v.rows || [];
  db = withUpsert(createMemorySupabase(plain, { unique: { training_assessment_answers: ['attempt_id', 'question_index'] } }));
}

beforeEach(() => {
  process.env.PORTAL_ASSESSMENTS_TEST_ENABLE = '1';
  jest.resetModules();
  jest.doMock('../../dashboard/config/supabase', () => ({ from: (...a) => db.from(...a), rpc: jest.fn().mockResolvedValue({ error: null }) }));
  const { installTrainingDelegation } = require('../fixtures/delegate-training-to-bot');
  installTrainingDelegation(() => (...a) => db.from(...a));
  jest.doMock('../../dashboard/services/r2.service', () => ({
    generatePresignedUrl: jest.fn().mockResolvedValue(null),
    generatePresignedUrls: jest.fn().mockResolvedValue([]),
    isValidR2Url: jest.fn().mockReturnValue(true),
  }));
  jest.doMock('bcryptjs', () => ({ hash: jest.fn(), compare: jest.fn(), genSalt: jest.fn() }), { virtual: true });
  jest.doMock('express-rate-limit', () => jest.fn(() => (_q, _s, next) => next()), { virtual: true });
  jest.doMock('@aws-sdk/client-s3', () => ({ S3Client: jest.fn(), GetObjectCommand: jest.fn() }), { virtual: true });
});
afterEach(() => { delete process.env.PORTAL_ASSESSMENTS_TEST_ENABLE; jest.resetModules(); });

function findRoute(router, path) {
  for (const layer of router.stack) {
    if (layer.route && layer.route.methods.post && layer.route.path === path) return layer.route.stack.map((s) => s.handle);
  }
  return null;
}

async function post(path, { userId = USER, params = {}, body = {} } = {}) {
  const routes = require('../../dashboard/routes/portal.routes');
  const stack = findRoute(routes, path);
  if (!stack) throw new Error(`Route POST ${path} not found`);
  const req = { session: userId ? { portalUserId: userId, id: 's' } : null, params, body, query: {}, method: 'POST', path, ip: '127.0.0.1', headers: {}, get: () => undefined };
  let statusCode = 200;
  let payload = null;
  const res = { status(c) { statusCode = c; return this; }, json(b) { payload = b; return this; } };
  for (const h of stack) {
    let next = false;
    // eslint-disable-next-line no-await-in-loop
    await h(req, res, () => { next = true; });
    if (!next) break;
  }
  return { statusCode, payload };
}

const START = '/training/module/:id/quiz-attempts/start';
const ANSWER = '/training/module/:id/quiz-attempts/:attemptId/answer';
const FINISH = '/training/module/:id/quiz-attempts/:attemptId/finish';

const start = (userId = USER) => post(START, { userId, params: { id: String(MODULE) } });
const answer = (attemptId, question_id, chosen_option, userId = USER) =>
  post(ANSWER, { userId, params: { id: String(MODULE), attemptId }, body: { question_id, chosen_option } });
const finish = (attemptId, userId = USER) => post(FINISH, { userId, params: { id: String(MODULE), attemptId } });

const attempts = () => db.rows('training_assessment_attempts');
const answers = () => db.rows('training_assessment_answers');
const progress = () => db.rows('teacher_training_progress');


const served = (payload) => payload.questions;

describe('the key is sent only when the switch is on for her', () => {
  it('no row: no key, as before', async () => {
    seed();
    const { statusCode, payload } = await start();
    expect(statusCode).toBe(200);
    expect(served(payload).every((q) => !('key' in q))).toBe(true);
  });

  it('true: every served question carries its key, in canonical values', async () => {
    seed({ phoneMarking: true });
    const { payload } = await start();
    const keyOf = Object.fromEntries(served(payload).map((q) => [q.id, q.key]));
    const bank = { 101: '2', 102: '1', 103: '1,3' };
    for (const q of served(payload)) {
      expect(keyOf[q.id]).toBe(bank[q.id]);
      // every value in the key is one the page can show
      for (const v of keyOf[q.id].split(',')) expect(q.options.map((o) => o.value)).toContain(v);
    }
  });

  it('a pick-all key is sorted and de-duplicated, as the bot compares it', async () => {
    seed({ phoneMarking: true });
    db.rows('training_questions').find((q) => q.id === 103).correct_option = ' 3, 1,3';
    const { payload } = await start();
    const q3 = served(payload).find((q) => q.id === 103);
    if (q3) expect(q3.key).toBe('1,3');
  });

  // One seed per test: the switch is cached for 30 s, so a second seed in the same test would read the first.
  it('a list naming her: key', async () => {
    seed({ phoneMarking: [USER] });
    expect(served((await start()).payload).every((q) => typeof q.key === 'string')).toBe(true);
  });

  it('a list without her: no key', async () => {
    seed({ phoneMarking: [OTHER] });
    expect(served((await start()).payload).every((q) => !('key' in q))).toBe(true);
  });

  it.each([[{}], ['yes'], [1], [[]]])('a malformed value (%j) is off', async (value) => {
    seed({ phoneMarking: value });
    expect(served((await start()).payload).every((q) => !('key' in q))).toBe(true);
  });
});

describe('the server still marks every answer', () => {
  it('with the switch on, a wrong answer is stored wrong and a right one right, whatever the page showed', async () => {
    seed({ phoneMarking: true });
    const { payload } = await start();
    const attemptId = payload.attempt.id;
    const [first, second] = served(payload);
    const wrong = first.options.map((o) => o.value).find((v) => v !== first.key);
    const r1 = await answer(attemptId, first.id, wrong);
    expect(r1.payload.is_correct).toBe(false);
    const r2 = await answer(attemptId, second.id, second.key);
    expect(r2.payload.is_correct).toBe(true);
    expect(answers().map((a) => a.is_correct)).toEqual([false, true]);
  });
});
