'use strict';
/**
 * app_settings `quiz_new_builds` = "off" and the day-3 retest sweep. Nobody asked for a retest, so one that was made
 * and then stopped at its build would message a teacher about a quiz they never requested, and the original would
 * already be marked as retested. Off, the sweep makes nothing: a later tick, still inside the 3–4 day window, can.
 * In-memory DB; queue and Redis mocked.
 */
const { makeDb } = require('./helpers/memory-db');

let mockDb;
jest.mock('../../bot/shared/config/supabase', () => ({ from: (...a) => mockDb.from(...a), rpc: (...a) => mockDb.rpc(...a) }));
jest.mock('../../bot/shared/services/cache/railway-redis.service', () => ({ setNX: jest.fn(async () => true) }));
jest.mock('../../bot/shared/services/queue', () => ({ queueJob: jest.fn(async () => ({ ok: true })) }));
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn() }));
jest.mock('../../bot/shared/utils/structured-logger', () => ({ logEvent: jest.fn() }));

const Redis = require('../../bot/shared/services/cache/railway-redis.service');
const Queue = require('../../bot/shared/services/queue');
const Flag = require('../../bot/shared/services/quiz/quiz-v21-flag');
const Sweep = require('../../bot/shared/services/quiz/quiz-retest-sweep');

const NOW = new Date('2026-10-20T06:00:00Z'); // 11:00 PKT
const original = () => ({
  id: 'Q1', teacher_id: 'T1', coaching_session_id: null, quiz_source: 'lp_v8', topic: 'Adding', subject: 'maths', grade: '2',
  language: 'en', status: 'sent', meta: { lessons: [{ lesson_id: 'L1' }], digest: { slos: [{ id: 'S1' }] }, step: 'sent' },
  created_at: new Date(NOW.getTime() - 3.5 * 864e5).toISOString(),
});

function seed(setting) {
  mockDb = makeDb({
    app_settings: [{ key: 'quiz_slo_retest_enabled', value: true }, ...(setting === undefined ? [] : [{ key: 'quiz_new_builds', value: setting }])],
    quizzes: [original()],
    quiz_sessions: [{ id: 's1', quiz_id: 'Q1', status: 'completed' }],
    quiz_questions: [],
    users: [{ id: 'T1', phone_number: '920000000001' }],
  });
}

beforeEach(() => { jest.clearAllMocks(); Flag._reset(); });

test('off: no retest is made, locked or queued, and the original is not marked as retested', async () => {
  seed('off');
  expect(await Sweep.sweep({ now: NOW })).toEqual({ skipped: 'builds_off' });
  expect(mockDb.tables.quizzes).toEqual([original()]);
  expect(Redis.setNX).not.toHaveBeenCalled();
  expect(Queue.queueJob).not.toHaveBeenCalled();
});

test('back on at a later tick: the retest is made', async () => {
  seed('off');
  await Sweep.sweep({ now: NOW });
  mockDb.tables.app_settings = mockDb.tables.app_settings.filter((r) => r.key !== 'quiz_new_builds');
  expect((await Sweep.sweep({ now: NOW })).made).toBe(1);
});

test.each([['no row', undefined], ['on', 'on']])('%s: the sweep runs as before', async (_name, value) => {
  seed(value);
  expect((await Sweep.sweep({ now: NOW })).made).toBe(1);
  expect(Queue.queueJob).toHaveBeenCalledTimes(1);
});
