'use strict';
/**
 * The worker asks the clean-up every hour, on the replicas that serve the main queue, and never lets it hurt the worker.
 * The script for a dry run by hand can only count.
 */
const { scheduleSevenDayCleanup, FIRST_MS, TICK_MS } = require('../../bot/workers/seven-day-cleanup-schedule');
const { settingFrom } = require('../../bot/scripts/seven-day-cleanup-dry-run');

const timers = () => { const t = { first: null, every: null }; return { t, setTimeoutFn: (fn, ms) => { t.first = [fn, ms]; return { unref() {} }; }, setIntervalFn: (fn, ms) => { t.every = [fn, ms]; return { unref() {} }; } }; };

test('first a few minutes after boot, then every hour, with the worker\'s own shutdown sign', async () => {
  const c = timers(); const tick = jest.fn(async () => null); const worker = { isShuttingDown: false };
  scheduleSevenDayCleanup({ worker, hasMainQueue: true, ...c, tick });
  expect(c.t.first[1]).toBe(FIRST_MS);
  await c.t.first[0]();
  expect(c.t.every[1]).toBe(TICK_MS);
  await c.t.every[0]();
  expect(tick).toHaveBeenCalledTimes(2);
  const { stop } = tick.mock.calls[0][0];
  expect(stop()).toBe(false);
  worker.isShuttingDown = true;
  expect(stop()).toBe(true);
  await c.t.every[0]();
  expect(tick).toHaveBeenCalledTimes(2);
});
test('not on a replica without the main queue', () => {
  const c = timers();
  expect(scheduleSevenDayCleanup({ hasMainQueue: false, ...c })).toBeNull();
  expect(c.t.first).toBeNull();
});
test('an error stays inside, and a night that is still running is not started again', async () => {
  const c = timers(); let end; const tick = jest.fn(() => new Promise((_, no) => { end = no; }));
  const job = scheduleSevenDayCleanup({ hasMainQueue: true, ...c, tick });
  const one = job.tick(); const two = job.tick();
  expect(tick).toHaveBeenCalledTimes(1);
  end(new Error('broken'));
  await expect(Promise.all([one, two])).resolves.toEqual([null, null]);
});
test('the worker starts it', () => {
  const src = require('fs').readFileSync(require.resolve('../../bot/workers/sqs-worker'), 'utf8').replace(/\/\/.*$/gm, '');
  expect(src).toMatch(/require\('\.\/seven-day-cleanup-schedule'\)\.scheduleSevenDayCleanup\(\{ worker: w, hasMainQueue: SQSCoachingWorker\._enabledQueues\(\)\.has\('main'\) \}\)/);
});
test('by hand: a dry run with its days, start and size; anything else is refused', () => {
  expect(settingFrom([])).toEqual({ mode: 'dry_run' });
  expect(settingFrom(['--days', '10', '--from', '2027-02-01', '--per-run', '50'])).toEqual({ mode: 'dry_run', days: 10, from: '2027-02-01', per_run: 50 });
  for (const bad of [['--mode', 'on'], ['--delete'], ['--days'], ['--days', '2'], ['--from', 'yesterday']]) expect(() => settingFrom(bad)).toThrow();
});
