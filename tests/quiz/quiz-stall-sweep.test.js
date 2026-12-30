'use strict';
/**
 * The stalled-quiz sweep (bd-ehz254.35). A quiz whose generate job was cut off by a run of worker restarts
 * (each restart kills the job; the 4th receive goes to the dead-letter queue) stayed `generating` for ever:
 * the teacher said yes and never heard again. The sweep requeues such a quiz ONCE after 30 silent minutes,
 * then fails it and tells the teacher. Rows older than a day are failed without a message. In-memory DB.
 */
const { makeDb } = require('./helpers/memory-db');

let mockDb;
jest.mock('../../bot/shared/config/supabase', () => ({ from: (...a) => mockDb.from(...a) }));
jest.mock('../../bot/shared/services/queue', () => ({ queueJob: jest.fn(async () => ({ ok: true })) }));
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn() }));
jest.mock('../../bot/shared/utils/structured-logger', () => ({ logEvent: jest.fn() }));
jest.mock('../../bot/shared/services/quiz/transcript-quiz-generate.service', () => ({ tellTeacherFailed: jest.fn(async () => {}) }));

const queue = require('../../bot/shared/services/queue');
const Generate = require('../../bot/shared/services/quiz/transcript-quiz-generate.service');
const Sweep = require('../../bot/shared/services/quiz/quiz-stall-sweep');

const MIN = 60000;
const NOW = Date.parse('2026-12-07T08:00:00Z');
const ago = (m) => new Date(NOW - m * MIN).toISOString();
const quiz = (id, minutes, meta = {}, over = {}) => ({
  id, teacher_id: 'T1', quiz_source: 'transcript', status: 'generating', created_at: ago(minutes),
  meta: { step: 'author', accepted_at: ago(minutes), source: 'self', ...meta }, ...over,
});
const seed = (quizzes) => {
  mockDb = makeDb({ quizzes, users: [{ id: 'T1', phone_number: '920000000001', preferred_language: 'ur' }] });
};
const row = (id) => mockDb.tables.quizzes.find((q) => q.id === id);

beforeEach(() => { jest.clearAllMocks(); delete process.env.QUIZ_STALL_SWEEP; });

test('a quiz still inside its 30 minutes is left alone', async () => {
  seed([quiz('Q1', 20)]);
  const out = await Sweep.sweepStalledQuizzes({ now: NOW });
  expect(out).toEqual(expect.objectContaining({ requeued: [], failed: [] }));
  expect(row('Q1').status).toBe('generating');
  expect(queue.queueJob).not.toHaveBeenCalled();
});

test('silent 30+ min, never requeued → requeued once, marked, teacher not messaged', async () => {
  seed([quiz('Q1', 45)]);
  const out = await Sweep.sweepStalledQuizzes({ now: NOW });
  expect(out.requeued).toEqual(['Q1']);
  expect(row('Q1').status).toBe('generating');
  expect(row('Q1').meta.stall_requeued_at).toBe(new Date(NOW).toISOString());
  expect(row('Q1').meta.step).toBe('author');
  expect(queue.queueJob).toHaveBeenCalledWith('Q1', 'quiz_generate', expect.objectContaining({ quizId: 'Q1' }), expect.any(Object));
  expect(queue.queueJob.mock.calls[0][2].phone).toBeUndefined();
  expect(Generate.tellTeacherFailed).not.toHaveBeenCalled();
});

test('two replicas sweeping at once → requeued exactly once', async () => {
  seed([quiz('Q1', 45)]);
  await Promise.all([Sweep.sweepStalledQuizzes({ now: NOW }), Sweep.sweepStalledQuizzes({ now: NOW })]);
  expect(queue.queueJob).toHaveBeenCalledTimes(1);
});

test('requeued 30+ min ago and still generating → failed as model_failed, teacher told in their language', async () => {
  seed([quiz('Q1', 80, { stall_requeued_at: ago(35) })]);
  const out = await Sweep.sweepStalledQuizzes({ now: NOW });
  expect(out.failed).toEqual(['Q1']);
  expect(row('Q1').status).toBe('failed');
  expect(row('Q1').meta).toEqual(expect.objectContaining({ step: 'failed', error: 'model_failed', stalled_at_step: 'author' }));
  expect(row('Q1').meta.failed_at).toBeTruthy();
  expect(queue.queueJob).not.toHaveBeenCalled();
  expect(Generate.tellTeacherFailed).toHaveBeenCalledTimes(1);
  const [phone, lang, id, reason, source, extra] = Generate.tellTeacherFailed.mock.calls[0];
  expect([phone, lang, id, reason, source]).toEqual(['920000000001', 'ur', 'Q1', 'model_failed', 'transcript']);
  expect(extra).toEqual(expect.objectContaining({ step: 'stalled' }));
});

test('requeued under 30 min ago → left to run', async () => {
  seed([quiz('Q1', 50, { stall_requeued_at: ago(10) })]);
  const out = await Sweep.sweepStalledQuizzes({ now: NOW });
  expect(out).toEqual(expect.objectContaining({ requeued: [], failed: [] }));
  expect(row('Q1').status).toBe('generating');
});

test('two replicas failing at once → the teacher is told once', async () => {
  seed([quiz('Q1', 80, { stall_requeued_at: ago(35) })]);
  await Promise.all([Sweep.sweepStalledQuizzes({ now: NOW }), Sweep.sweepStalledQuizzes({ now: NOW })]);
  expect(Generate.tellTeacherFailed).toHaveBeenCalledTimes(1);
});

test('a marker from an EARLIER attempt (quiz re-claimed since) does not count: requeued afresh', async () => {
  seed([quiz('Q1', 40, { stall_requeued_at: ago(300), claimed_at: ago(40) }, { created_at: ago(400) })]);
  const out = await Sweep.sweepStalledQuizzes({ now: NOW });
  expect(out.requeued).toEqual(['Q1']);
});

test('generating 2h+ with no marker (a live run wrote it away) → failed and told, never requeued again', async () => {
  seed([quiz('Q1', 150)]);
  const out = await Sweep.sweepStalledQuizzes({ now: NOW });
  expect(out.failed).toEqual(['Q1']);
  expect(queue.queueJob).not.toHaveBeenCalled();
  expect(Generate.tellTeacherFailed).toHaveBeenCalledTimes(1);
});

test('a leftover older than a day → failed with NO message and no requeue', async () => {
  seed([quiz('Q1', 60 * 24 * 80, { step: 'digest', accepted_at: undefined, claimed_at: ago(60 * 24 * 80) })]);
  const out = await Sweep.sweepStalledQuizzes({ now: NOW });
  expect(out.failed).toEqual(['Q1']);
  expect(row('Q1').status).toBe('failed');
  expect(row('Q1').meta.error).toBe('model_failed');
  expect(queue.queueJob).not.toHaveBeenCalled();
  expect(Generate.tellTeacherFailed).not.toHaveBeenCalled();
});

test('a quiz made in the report page is requeued with the no-send phone and failed with it', async () => {
  const { PAGE_NO_SEND } = require('../../bot/shared/services/quiz/page-no-send');
  seed([quiz('Q1', 45, { made_via: 'page' }), quiz('Q2', 80, { made_via: 'page', stall_requeued_at: ago(35) })]);
  await Sweep.sweepStalledQuizzes({ now: NOW });
  expect(queue.queueJob.mock.calls[0][2].phone).toBe(PAGE_NO_SEND);
  expect(Generate.tellTeacherFailed.mock.calls[0][0]).toBe(PAGE_NO_SEND);
});

test('a class evening round fails with its no-send marker, never a phone', async () => {
  const { NO_SEND } = require('../../bot/shared/services/quiz/web-quiz-evening-round');
  seed([quiz('Q1', 80, { source: 'evening_round', stall_requeued_at: ago(35) })]);
  await Sweep.sweepStalledQuizzes({ now: NOW });
  expect(Generate.tellTeacherFailed.mock.calls[0][0]).toBe(NO_SEND);
});

test('other statuses are never touched', async () => {
  seed([quiz('Q1', 80, {}, { status: 'ready' }), quiz('Q2', 80, {}, { status: 'offered' })]);
  await Sweep.sweepStalledQuizzes({ now: NOW });
  expect(row('Q1').status).toBe('ready');
  expect(row('Q2').status).toBe('offered');
  expect(queue.queueJob).not.toHaveBeenCalled();
});

test('QUIZ_STALL_SWEEP=off → nothing read or written', async () => {
  process.env.QUIZ_STALL_SWEEP = 'off';
  seed([quiz('Q1', 80, { stall_requeued_at: ago(35) })]);
  const out = await Sweep.sweepStalledQuizzes({ now: NOW });
  expect(out).toEqual(expect.objectContaining({ off: true }));
  expect(mockDb.from).not.toHaveBeenCalled();
});

test('a database error never throws out of the sweep', async () => {
  mockDb = makeDb({ quizzes: [] }, { failTables: ['quizzes'] });
  await expect(Sweep.sweepStalledQuizzes({ now: NOW })).resolves.toEqual(expect.objectContaining({ error: expect.any(String) }));
});
