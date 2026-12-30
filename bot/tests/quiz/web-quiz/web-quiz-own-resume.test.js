'use strict';
/**
 * bd-q8wt5e.20 (WQ038): on a shared phone, a child who taps their OWN card after a sibling played continues their open
 * quiz (app_settings web_quiz_own_resume, default OFF). The page keeps one sitting per quiz per phone, so after the
 * sibling's turn its stored `st` is the sibling's and the child's card tap carries no resume_st; today the server then
 * inserts a second sitting and the child restarts at question 1.
 *
 * On: a chip start finds that child's own in_progress, unexpired sitting on this class code started from THIS phone
 * (device_ref) and resumes it. Never another child's sitting, never another phone's, never a finished or expired one.
 * Supabase is the boundary (fake-supabase); every first-party module on the path runs for real.
 */
jest.mock('../../../shared/config/supabase', () => ({}));
jest.mock('../../../shared/services/queue/sqs-queue.service', () => ({ queueJob: jest.fn().mockResolvedValue({ MessageId: 'm1' }) }));
jest.mock('../../../shared/services/cache/railway-redis.service', () => ({
  isAvailable: () => true, setNX: jest.fn(async () => true), get: jest.fn(async () => null), set: jest.fn(async () => true), delete: jest.fn(async () => true),
}));
jest.mock('../../../shared/services/whatsapp.service', () => ({ sendMessage: jest.fn() }));
jest.mock('../../../shared/utils/logger', () => ({ logToFile: jest.fn(), logError: jest.fn(), logWarn: jest.fn(), logInfo: jest.fn() }));
jest.mock('../../../shared/utils/structured-logger', () => ({ logEvent: jest.fn(), getCurrentCorrelationId: () => null }));
jest.mock('openchemlib', () => require('../../../../tests/__mocks__/openchemlib.js'));

const { makeFake } = require('./fake-supabase');
const F = require('./web-quiz-identity-fixture');

const PHONE = 'SharedPhoneDeviceRef01';
const OTHER = 'OtherPhoneDeviceRef002';
const Q1 = '99999991-9999-4999-8999-999999999999';
const Q2 = '99999992-9999-4999-8999-999999999999';
let fake;
let WQ;
let T;

function fresh({ on = true } = {}) {
  jest.resetModules();
  const db = F.db({ flag: 'v2' });
  if (on) db.app_settings.push({ key: 'web_quiz_own_resume', value: true });
  fake = makeFake(db);
  Object.assign(require('../../../shared/config/supabase'), { from: fake.from, rpc: fake.rpc });
  WQ = require('../../../shared/services/quiz/web-quiz.service');
  T = require('../../../shared/services/quiz/web-quiz-token');
}

const SAVED = { ...process.env };
beforeEach(() => { process.env = { ...SAVED, INTERNAL_API_KEY: 'test-key', WEB_QUIZ_TOKEN_SECRET: 'own-resume-secret' }; });
afterAll(() => { process.env = SAVED; });

const chip = (n) => T.chipId(F.SC, F.kid(n));
const start = (n, device = PHONE, extra = {}) => WQ.startSession({ code: 'AB12CD', device_ref: device, chip: chip(n), via: 'name', ...extra });
const sid = (r) => T.verify(r.st, 's').sid;
const answer = (sessionId, q) => fake.db.quiz_answers.push({ session_id: sessionId, question_id: q, selected_option: 'B', is_correct: true });
const rowsOf = (n) => fake.db.quiz_sessions.filter((s) => s.student_id === F.kid(n));

/** Tooba (kid 1) answers 2, Yusra (kid 2) plays on the same phone, Tooba taps her own card (no resume_st). */
async function wq038(device = PHONE) {
  const tooba = await start(1);
  answer(sid(tooba), Q1); answer(sid(tooba), Q2);
  const yusra = await start(2);
  answer(sid(yusra), Q1);
  const back = await start(1, device);
  return { tooba, yusra, back };
}

test('WQ038 on: Tooba\'s own card continues her open quiz from question 3 — no second sitting', async () => {
  fresh();
  const { tooba, yusra, back } = await wq038();
  expect(sid(yusra)).not.toBe(sid(tooba));
  expect(sid(back)).toBe(sid(tooba));
  expect(back.resume.answered.sort()).toEqual([Q1, Q2]);
  expect(back.child.chip).toBe(chip(1));
  expect(rowsOf(1)).toHaveLength(1);
  // Yusra's answer stays on Yusra's sitting.
  expect(fake.db.quiz_answers.filter((a) => a.session_id === sid(tooba))).toHaveLength(2);
});

test('on: another phone never resumes this phone\'s sitting', async () => {
  fresh();
  const { tooba, back } = await wq038(OTHER);
  expect(sid(back)).not.toBe(sid(tooba));
  expect(back.resume.answered).toEqual([]);
  expect(rowsOf(1)).toHaveLength(2);
});

test('on: a finished or expired sitting is never resumed', async () => {
  fresh();
  const first = await start(1);
  const row = fake.db.quiz_sessions.find((s) => s.id === sid(first));
  row.expires_at = new Date(Date.now() - 1000).toISOString();
  const again = await start(1);
  expect(sid(again)).not.toBe(sid(first));
  const row2 = fake.db.quiz_sessions.find((s) => s.id === sid(again));
  row2.status = 'completed';
  const third = await start(1);
  expect([sid(first), sid(again)]).not.toContain(sid(third));
});

test('on: a sibling\'s card never lands in the first child\'s sitting', async () => {
  fresh();
  const tooba = await start(1);
  answer(sid(tooba), Q1);
  const yusra = await start(2);
  expect(sid(yusra)).not.toBe(sid(tooba));
  expect(yusra.resume.answered).toEqual([]);
  expect(yusra.child.chip).toBe(chip(2));
});

test('off: today\'s behaviour — the card tap starts a new sitting at question 1', async () => {
  fresh({ on: false });
  const { tooba, back } = await wq038();
  expect(sid(back)).not.toBe(sid(tooba));
  expect(back.resume.answered).toEqual([]);
  expect(rowsOf(1)).toHaveLength(2);
});
