'use strict';
// The bandit's nightly step (bd-9nb6s0.25.1): the tracker cron calls recompute() after a rollup that ran. At most once
// per PKT day per test it reads the rollup rows, computes Thompson weights and writes app_settings ab_bandit:<test_id>
// with its inputs and a capped change log. Flag absent = OFF: one flag read, nothing else read or written.
const mockLogToFile = jest.fn();
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: (...a) => mockLogToFile(...a) }));
const svc = require('../../bot/shared/services/ab-bandit/ab-bandit.service');

const ALLOC = {
  kind: 'bandit', arms: ['a', 'b', 'c'], metric_id: 'm', measure: 'binary', direction: 'higher', floor: 0.1,
  min_units_per_arm: 5, period_kind: 'day',
};
const ENTRY = { test_id: 'ict-bandit', flag_key: 'ab_bandit_demo', card_sha256: 'a'.repeat(64), allocation: ALLOC };
const LOCK = { test_id: 'ict-bandit', status: 'running', unit_kind: 'phone_group', metric_ids: ['m'], call: null };
const NOW = () => new Date('2026-12-02T20:00:00Z'); // 03 Dec in PKT

function rows() {
  const out = [];
  for (let i = 0; i < 50; i += 1) {
    out.push({ arm: 'a', unit_id: `a${i}`, period_kind: 'day', metric_id: 'm', n: 1, s: i < 5 ? 1 : 0 });
    out.push({ arm: 'b', unit_id: `b${i}`, period_kind: 'day', metric_id: 'm', n: 1, s: i < 30 ? 1 : 0 });
    out.push({ arm: 'c', unit_id: `c${i}`, period_kind: 'day', metric_id: 'm', n: 1, s: i < 5 ? 1 : 0 });
  }
  return out;
}

function store({ flag = true, lock = LOCK, prev = null, rollup = rows() } = {}) {
  const calls = { settings: [], locks: 0, rollups: 0, writes: [] };
  return {
    calls,
    readSetting: async (k) => { calls.settings.push(k); return k === 'bandit_allocation_enabled' ? flag : prev; },
    readLock: async () => { calls.locks += 1; return lock; },
    readRollup: async () => { calls.rollups += 1; return rollup; },
    writeSetting: async (k, v) => { calls.writes.push([k, v]); },
  };
}

beforeEach(() => mockLogToFile.mockClear());

test('flag absent = OFF: one flag read, nothing else', async () => {
  const s = store({ flag: null });
  expect(await svc.recompute({ ...s, entries: [ENTRY], now: NOW })).toEqual({ outcome: 'off' });
  expect(s.calls).toEqual({ settings: ['bandit_allocation_enabled'], locks: 0, rollups: 0, writes: [] });
});

test('flag on: writes weights, p_best, inputs and a log line, and logs to Axiom', async () => {
  const s = store();
  const out = await svc.recompute({ ...s, entries: [ENTRY], now: NOW, seed: 1 });
  expect(out.outcome).toBe('ran');
  expect(out.tests).toEqual([{ test_id: 'ict-bandit', outcome: 'written' }]);
  const [key, v] = s.calls.writes[0];
  expect(key).toBe('ab_bandit:ict-bandit');
  expect(v.test_id).toBe('ict-bandit');
  expect(v.as_of).toBe('2026-12-03');
  expect(v.shares_bp.b).toBeGreaterThan(v.shares_bp.a);
  expect(v.shares_bp.a).toBeGreaterThanOrEqual(1000);
  expect(v.inputs.units).toEqual({ a: 50, b: 50, c: 50 });
  expect(v.log).toHaveLength(1);
  expect(v.log[0]).toMatchObject({ as_of: '2026-12-03', shares_bp: v.shares_bp, inputs: v.inputs });
  expect(mockLogToFile).toHaveBeenCalledWith(expect.stringContaining('A/B bandit'), expect.objectContaining({ test_id: 'ict-bandit' }));
});

test('already computed today: skipped, nothing read beyond the stored value', async () => {
  const s = store({ prev: { as_of: '2026-12-03', shares_bp: { a: 5000, b: 5000 }, log: [] } });
  const out = await svc.recompute({ ...s, entries: [ENTRY], now: NOW });
  expect(out.tests).toEqual([{ test_id: 'ict-bandit', outcome: 'done_today' }]);
  expect(s.calls.rollups).toBe(0);
  expect(s.calls.writes).toEqual([]);
});

test('the change log appends to the previous one and is capped', async () => {
  const old = Array.from({ length: svc.LOG_CAP }, (_, i) => ({ as_of: `old-${i}` }));
  const s = store({ prev: { as_of: '2026-12-02', shares_bp: null, log: old } });
  await svc.recompute({ ...s, entries: [ENTRY], now: NOW, seed: 1 });
  const v = s.calls.writes[0][1];
  expect(v.log).toHaveLength(svc.LOG_CAP);
  expect(v.log[v.log.length - 1].as_of).toBe('2026-12-03');
  expect(v.log[0].as_of).toBe('old-1');
});

test('a school-split test is refused with a plain reason and nothing written', async () => {
  const s = store({ lock: { ...LOCK, unit_kind: 'school' } });
  const out = await svc.recompute({ ...s, entries: [ENTRY], now: NOW });
  expect(out.tests[0]).toMatchObject({ test_id: 'ict-bandit', outcome: 'refused' });
  expect(out.tests[0].why).toMatch(/school/);
  expect(s.calls.rollups).toBe(0);
  expect(s.calls.writes).toEqual([]);
  expect(mockLogToFile).toHaveBeenCalledWith(expect.stringContaining('refused'), expect.objectContaining({ why: expect.any(String) }), 'warn');
});

test('a two-arm test is refused (the bandit runs on three or more arms) and nothing is read or written', async () => {
  const s = store();
  const two = { ...ENTRY, allocation: { ...ALLOC, arms: ['a', 'b'] } };
  const out = await svc.recompute({ ...s, entries: [two], now: NOW });
  expect(out.tests[0]).toMatchObject({ test_id: 'ict-bandit', outcome: 'refused' });
  expect(out.tests[0].why).toMatch(/three or more arms/);
  expect(s.calls.rollups).toBe(0);
  expect(s.calls.writes).toEqual([]);
});

test('entries that do not opt in are not touched', async () => {
  const { allocation, ...plain } = ENTRY;
  const s = store();
  const out = await svc.recompute({ ...s, entries: [plain], now: NOW });
  expect(out).toEqual({ outcome: 'ran', tests: [] });
  expect(s.calls.locks).toBe(0);
});

test('a failing read for one test is reported and does not throw', async () => {
  const s = store();
  s.readRollup = async () => { throw new Error('timeout'); };
  const out = await svc.recompute({ ...s, entries: [ENTRY], now: NOW });
  expect(out.tests[0]).toMatchObject({ test_id: 'ict-bandit', outcome: 'failed', error: 'timeout' });
});

test('a failing flag read reads as OFF', async () => {
  const s = store();
  s.readSetting = async () => { throw new Error('down'); };
  expect(await svc.recompute({ ...s, entries: [ENTRY], now: NOW })).toEqual({ outcome: 'off' });
});
