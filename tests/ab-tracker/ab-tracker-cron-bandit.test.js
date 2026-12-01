'use strict';
// The cron's bandit step (bd-9nb6s0.25.1): after a rollup that ran, after the ledger and the switch. Never changes the
// exit code.
const mockLogToFile = jest.fn();
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: (...a) => mockLogToFile(...a) }));
const { main } = require('../../bot/scripts/ab-tracker-cron');

const deps = (outcome) => ({
  run: jest.fn(async () => ({ outcome })),
  ledger: jest.fn(async () => ({ outcome: 'advanced' })),
  switcher: jest.fn(async () => ({ outcome: 'switched' })),
  bandit: jest.fn(async () => ({ outcome: 'off' })),
  redis: { close: jest.fn(async () => {}) },
  flush: jest.fn(async () => {}),
  exit: jest.fn(),
});

test('runs once after the switch step, before Redis closes, and its outcome is logged', async () => {
  const d = deps('ran');
  await main(d);
  expect(d.bandit).toHaveBeenCalledTimes(1);
  expect(d.bandit.mock.invocationCallOrder[0]).toBeGreaterThan(d.switcher.mock.invocationCallOrder[0]);
  expect(d.bandit.mock.invocationCallOrder[0]).toBeLessThan(d.redis.close.mock.invocationCallOrder[0]);
  expect(mockLogToFile).toHaveBeenCalledWith('A/B tracker cron: done', expect.objectContaining({ bandit: 'off' }));
  expect(d.exit).toHaveBeenCalledWith(0);
});

it.each(['off', 'not_due', 'skipped', 'partial'])('skips the bandit when the rollup is %s', async (o) => {
  const d = deps(o);
  await main(d);
  expect(d.bandit).not.toHaveBeenCalled();
});

test('a bandit step that throws leaves the exit code at the rollup\'s', async () => {
  const d = deps('ran');
  d.bandit = jest.fn(async () => { throw new Error('boom'); });
  await main(d);
  expect(d.exit).toHaveBeenCalledWith(0);
});
