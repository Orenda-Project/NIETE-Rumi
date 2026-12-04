'use strict';
/**
 * bd-safqef.2: a child who answered every question of their sitting but never reached the score (closed the page, the
 * finish never arrived, an offline finish that was never sent) stayed in_progress, and the teacher's class report
 * (completed sittings only) showed them as not having played. Live NIETE 27 Nov-4 Dec: 14 such children.
 * finishAnsweredFor(shareCodeId) completes those sittings from the server just before the class report reads them,
 * with the page's own scoring. A part-answered sitting and a teacher's own run are left alone.
 */
jest.mock('../../../shared/config/supabase', () => ({}));
jest.mock('../../../shared/services/queue/sqs-queue.service', () => ({ queueJob: jest.fn().mockResolvedValue({ MessageId: 'm1' }) }));
jest.mock('../../../shared/services/cache/railway-redis.service', () => {
  const keys = new Map();
  return {
    __keys: keys,
    setNX: jest.fn(async (k, v) => { if (keys.has(k)) return false; keys.set(k, v); return true; }),
    get: jest.fn(async (k) => keys.get(k) || null),
    set: jest.fn(async (k, v) => { keys.set(k, v); return true; }),
    delete: jest.fn(async (k) => keys.delete(k)),
  };
});
jest.mock('../../../shared/services/whatsapp.service', () => ({
  sendMessage: jest.fn(), sendImageFromBuffer: jest.fn(), sendDocument: jest.fn(), sendInteractiveButtons: jest.fn(),
}));
jest.mock('../../../shared/utils/logger', () => ({ logToFile: jest.fn(), logError: jest.fn() }));
jest.mock('../../../shared/utils/structured-logger', () => ({ logEvent: jest.fn() }));
// The figure engine pulls in openchemlib (ESM); the repo's CJS stand-in lets a figure really draw here.
jest.mock('openchemlib', () => require('../../../../tests/__mocks__/openchemlib.js'));
// E2 asks for the quiz's read-aloud clips in the background; publishing has its own suite
// (web-quiz-publish.test.js, network mocked at its edge), so here only the ask is observed.
jest.mock('../../../shared/services/quiz/web-quiz-publish.service', () => ({
  ...jest.requireActual('../../../shared/services/quiz/web-quiz-publish.service'),
  ensureQuizAudio: jest.fn(() => Promise.resolve({ skipped: 'test' })),
  requestQuizAudio: jest.fn(() => Promise.resolve({ skipped: 'test' })),
}));

const { makeFake } = require('./fake-supabase');
const supabase = require('../../../shared/config/supabase');
const { logEvent } = require('../../../shared/utils/structured-logger');
const Finish = require('../../../shared/services/quiz/web-quiz-answered-finish');

const TEACHER = '11111111-1111-4111-8111-111111111111';
const QUIZ = '22222222-2222-4222-8222-222222222222';
const SC = '33333333-3333-4333-8333-333333333333';
const KID_A = '44444444-4444-4444-8444-444444444444';
const KID_B = '55555555-5555-4555-8555-555555555555';
const KID_C = '66666666-6666-4666-8666-666666666666';
const qid = (n) => `9999999${n}-9999-4999-8999-999999999999`;
const ago = (h) => new Date(Date.now() - h * 3600000).toISOString();
const future = new Date(Date.now() + 86400000).toISOString();

let db;
const sitting = (id, extra) => ({ id, quiz_id: QUIZ, share_code_id: SC, student_name: 'Kid', user_id: null, status: 'in_progress',
  correct_answers: 0, total_questions_answered: 0, mastery_percentage: null, mastery_level: null, completed_at: null,
  created_at: ago(13), expires_at: future, invited_by_student_id: null, device_ref: 'dev', source: 'share_link', ...extra });
const answers = (sid, oks) => oks.map((ok, k) => ({ id: `${sid}-a${k}`, session_id: sid, question_id: qid(k + 1), selected_option: ok ? 'B' : 'A', is_correct: ok, created_at: ago(12) }));
beforeEach(() => {
  jest.clearAllMocks();
  db = {
    app_settings: [{ key: 'web_quiz', value: true }],
    quiz_share_codes: [{ id: SC, code: 'AB12CD', quiz_id: QUIZ, teacher_user_id: TEACHER, language: 'en', active: true, expires_at: future, invited_by_student_id: null, created_at: ago(14) }],
    quizzes: [{ id: QUIZ, topic: 'Parts of a plant', grade: '3', subject: 'Science', language: 'en', meta: { web_arm: 'web' }, quiz_source: 'transcript' }],
    quiz_questions: [1, 2, 3, 4].map((n) => ({ id: qid(n), quiz_id: QUIZ, external_id: `tq:${n}`, sort_order: n, question_text: `Q${n}`,
      option_a: 'Root', option_b: 'Leaf', option_c: 'Stem', option_d: null, correct_option: 'B', explanation: 'x', media: {}, render_pattern: 'P1' })),
    quiz_sessions: [
      sitting('s-all', { student_id: KID_B }),
      sitting('s-part', { student_id: KID_C }),
      sitting('s-teacher', { student_id: null, user_id: TEACHER }),
      sitting('s-done', { student_id: KID_A, status: 'completed', correct_answers: 4, total_questions_answered: 4, mastery_percentage: 100, completed_at: ago(12) }),
    ],
    quiz_answers: [...answers('s-all', [true, true, false, true]), ...answers('s-part', [true, false]),
      ...answers('s-teacher', [true, true, true, true]), ...answers('s-done', [true, true, true, true])],
  };
  Object.assign(supabase, makeFake(db));
});
const row = (id) => db.quiz_sessions.find((s) => s.id === id);

test('a sitting with every question answered is completed with the page\'s own score; the report then counts it', async () => {
  const n = await Finish.finishAnsweredFor(SC);
  expect(n).toBe(1);
  expect(row('s-all')).toMatchObject({ status: 'completed', correct_answers: 3, total_questions_answered: 4, mastery_percentage: 75, mastery_level: 'developing' });
  expect(row('s-all').completed_at).toBeTruthy();
  expect(logEvent).toHaveBeenCalledWith('web_quiz.session_completed', expect.objectContaining({ sessionId: 's-all', correct: 3, total: 4, pct: 75, by: 'server' }));
});

test('a part-answered sitting, a teacher\'s own run and a finished sitting are left as they are', async () => {
  await Finish.finishAnsweredFor(SC);
  expect(row('s-part')).toMatchObject({ status: 'in_progress', correct_answers: 0 });
  expect(row('s-teacher')).toMatchObject({ status: 'in_progress' });
  expect(row('s-done')).toMatchObject({ status: 'completed', correct_answers: 4, completed_at: db.quiz_sessions.find((s) => s.id === 's-done').completed_at });
});

test('running twice completes once; a failed read finishes nothing and never throws', async () => {
  expect(await Finish.finishAnsweredFor(SC)).toBe(1);
  expect(await Finish.finishAnsweredFor(SC)).toBe(0);
  supabase.from = () => { throw new Error('db down'); };
  await expect(Finish.finishAnsweredFor(SC)).resolves.toBe(0);
});

test('the scheduled class report job finishes the answered sittings before the report is built; the report service never requires it (no cycle)', () => {
  const fs = require('fs');
  const path = require('path');
  const worker = fs.readFileSync(path.join(__dirname, '../../../workers/sqs-worker.js'), 'utf8');
  const at = worker.indexOf("case 'quiz_video_report':");
  const finish = worker.indexOf("web-quiz-answered-finish').finishAnsweredFor(shareCodeId)", at);
  const gen = worker.indexOf("VideoQuizReport.generate(shareCodeId, { reason: 'scheduled' })", at);
  expect(at).toBeGreaterThan(-1);
  expect(finish).toBeGreaterThan(at);
  expect(gen).toBeGreaterThan(finish);
  const report = fs.readFileSync(path.join(__dirname, '../../../shared/services/quiz/video-quiz-report.service.js'), 'utf8');
  expect(report).not.toMatch(/web-quiz-answered-finish/);
});
