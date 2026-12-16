'use strict';
/**
 * The twice-a-day TDE tick job is ticked by the worker (bot/workers/tde-tick-schedule.js): main-queue
 * replicas only, a boot tick 5 minutes in and then hourly from that tick, timers unref'd, a throwing run never takes
 * the worker with it. The run reads its own switch (teacher_activity_slots) on every tick, so a flip needs no deploy.
 */
jest.mock('express', () => {
  const app = { get: jest.fn(), listen: jest.fn(() => ({})) };
  return jest.fn(() => app);
}, { virtual: true });
jest.mock('../../bot/shared/services/whatsapp.service', () => ({ sendMessage: jest.fn(), sendDocumentByLink: jest.fn() }));
jest.mock('../../bot/shared/services/coaching-orchestrator.service', () => ({}));
jest.mock('../../bot/workers/lesson-plan-extraction.worker', () => ({}));
jest.mock('../../bot/workers/lesson-plan-generation.worker', () => ({}));
jest.mock('../../bot/workers/video-generation.worker', () => ({}));
jest.mock('../../bot/workers/exam-grading.worker', () => ({}));
jest.mock('../../bot/shared/services/soniox-cleanup.service', () => ({ runSonioxCleanup: jest.fn() }));
jest.mock('../../bot/shared/services/lesson-plan-queue.service', () => ({}));
jest.mock('../../bot/shared/services/queue', () => ({ __isQueueSingleton: true, extendJobTimeout: jest.fn(() => Promise.resolve()) }));
jest.mock('../../bot/shared/services/teacher-development/messages/tde-messages.service', () => ({ run: jest.fn(async () => ({ outcome: 'off' })) }));
const mockLogToFile = jest.fn();
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: (...a) => mockLogToFile(...a) }));

const { scheduleTdeTick, FIRST_MS, TICK_MS } = require('../../bot/workers/tde-tick-schedule');

const timers = () => {
  let bootRun;
  const setTimeoutFn = jest.fn((fn) => { bootRun = fn; return { unref: jest.fn() }; });
  const setIntervalFn = jest.fn(() => ({ unref: jest.fn() }));
  return { setTimeoutFn, setIntervalFn, boot: () => bootRun() };
};

beforeEach(() => mockLogToFile.mockClear());

test('not a main-queue replica → not scheduled, said', () => {
  const t = timers();
  expect(scheduleTdeTick({ hasMainQueue: false, ...t })).toBeNull();
  expect(t.setTimeoutFn).not.toHaveBeenCalled();
  expect(mockLogToFile).toHaveBeenCalledWith(expect.stringMatching(/TDE tick.*not scheduled/i), expect.anything());
});

test('main queue → boot tick at 5 min, hourly from that tick, both unref\'d', async () => {
  const t = timers();
  const run = jest.fn(async () => ({ outcome: 'off' }));
  const out = scheduleTdeTick({ hasMainQueue: true, run, ...t });
  expect(FIRST_MS).toBe(5 * 60 * 1000);
  expect(TICK_MS).toBe(60 * 60 * 1000);
  expect(t.setTimeoutFn).toHaveBeenCalledWith(expect.any(Function), FIRST_MS);
  expect(t.setTimeoutFn.mock.results[0].value.unref).toHaveBeenCalled();
  expect(t.setIntervalFn).not.toHaveBeenCalled();
  await t.boot();
  expect(t.setIntervalFn).toHaveBeenCalledWith(out.tick, TICK_MS);
  expect(out.timer.unref).toHaveBeenCalled();
  expect(run).toHaveBeenCalledTimes(1);
});

test('a run that throws is logged and swallowed', async () => {
  const out = scheduleTdeTick({ hasMainQueue: true, run: jest.fn(async () => { throw new Error('boom'); }), ...timers() });
  await expect(out.tick()).resolves.toBeNull();
  expect(mockLogToFile).toHaveBeenCalledWith(expect.stringMatching(/TDE tick/i), { error: 'boom' }, 'error');
});

test('a tick while the worker shuts down does not run', async () => {
  const run = jest.fn();
  const out = scheduleTdeTick({ hasMainQueue: true, worker: { isShuttingDown: true }, run, ...timers() });
  await out.tick();
  expect(run).not.toHaveBeenCalled();
});

test('the worker boot step schedules it on a main-queue replica', () => {
  jest.useFakeTimers();
  const saved = process.env.WORKER_QUEUES;
  try {
    process.env.WORKER_QUEUES = 'main';
    require('../../bot/workers/sqs-worker').schedulePeriodicChecks({ worker: { isShuttingDown: false } });
    expect(mockLogToFile).toHaveBeenCalledWith(expect.stringMatching(/^TDE tick job scheduled/));
  } finally {
    if (saved === undefined) delete process.env.WORKER_QUEUES; else process.env.WORKER_QUEUES = saved;
    jest.clearAllTimers();
    jest.useRealTimers();
  }
});

// queue #492 — the messages job rides the same hourly tick, after the tick job, and neither can stop the other.
describe('the TDE messages job on the same tick', () => {
  test('runs after the tick job, every tick', async () => {
    const order = [];
    const out = scheduleTdeTick({ hasMainQueue: true, run: jest.fn(async () => { order.push('tick'); return { outcome: 'off' }; }), runMessages: jest.fn(async () => { order.push('messages'); }), ...timers() });
    await out.tick();
    expect(order).toEqual(['tick', 'messages']);
  });
  test('a throwing tick job does not stop the messages job', async () => {
    const runMessages = jest.fn(async () => ({}));
    const out = scheduleTdeTick({ hasMainQueue: true, run: jest.fn(async () => { throw new Error('boom'); }), runMessages, ...timers() });
    await expect(out.tick()).resolves.toBeNull();
    expect(runMessages).toHaveBeenCalledTimes(1);
  });
  test('a throwing messages job is logged and swallowed; the tick result still returns', async () => {
    const out = scheduleTdeTick({ hasMainQueue: true, run: jest.fn(async () => ({ outcome: 'ran' })), runMessages: jest.fn(async () => { throw new Error('bad'); }), ...timers() });
    await expect(out.tick()).resolves.toEqual({ outcome: 'ran' });
    expect(mockLogToFile).toHaveBeenCalledWith(expect.stringMatching(/TDE messages/i), { error: 'bad' }, 'error');
  });
  test('not while the worker shuts down', async () => {
    const runMessages = jest.fn();
    await scheduleTdeTick({ hasMainQueue: true, worker: { isShuttingDown: true }, run: jest.fn(), runMessages, ...timers() }).tick();
    expect(runMessages).not.toHaveBeenCalled();
  });
});
