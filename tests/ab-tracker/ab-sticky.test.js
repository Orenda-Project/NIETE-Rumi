'use strict';
// The sticky caller (bd-9nb6s0.25, Amena 1 Dec): once a teacher is in an arm, they stay there while the bandit's
// traffic shifts toward the leader. assignSticky reads the unit's ab_assignment arm, passes it to assignArmLive as
// heldArm with sticky: true, and records the first draw. A concluded test's switch winner still wins and writes nothing.
const fs = require('fs');
const os = require('os');
const path = require('path');
const ab = require('../../bot/shared/services/ab-assign.service');
const { assignSticky } = require('../../bot/shared/services/ab-sticky.service');

const SHA = 'a'.repeat(64);
const ENTRY = { test_id: 'ict-bandit', flag_key: 'ab_bandit_demo', card_sha256: SHA,
  allocation: { kind: 'bandit', arms: ['a', 'b', 'c'], metric_id: 'm', measure: 'binary', direction: 'higher', floor: 0.1 } };
const TEST = { testId: 'ict-bandit', flagKey: 'ab_bandit_demo', salt: 'ict-bandit:2026-12:v1',
  sharesBp: { a: 3334, b: 3333, c: 3333 }, controlArm: 'a' };
const ONLY = (arm) => ({ shares_bp: { a: 0, b: 0, c: 0, [arm]: 10000 } });

function repo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ab-sticky-'));
  fs.mkdirSync(path.join(dir, 'ab'));
  fs.writeFileSync(path.join(dir, 'ab', 'registry.json'), JSON.stringify({ tests: [ENTRY] }));
  return dir;
}
function memStore() {
  const rows = new Map();
  return {
    rows,
    writes: [],
    read: async (testId, unitId) => (rows.get(`${testId}|${unitId}`) || {}).arm || null,
    write: async function (row) {
      this.writes.push(row);
      const k = `${row.test_id}|${row.unit_id}`;
      if (rows.has(k)) return { ok: false, conflict: true };
      rows.set(k, row);
      return { ok: true };
    },
  };
}
const settings = (values) => async (k) => values[k] ?? null;
const opts = (values, store, extra = {}) => ({ log: () => {}, repoRoot: REPO, reader: settings(values), store, ...extra });
let REPO;

beforeAll(() => { REPO = repo(); });
beforeEach(() => ab._resetCache());

describe('assignSticky: a unit keeps its arm while the weights shift', () => {
  test('the first draw follows the weights and is recorded once', async () => {
    const store = memStore();
    const arm = await assignSticky({ ...TEST, unitId: 'u1', block: 'school-9' },
      opts({ bandit_allocation_enabled: true, 'ab_bandit:ict-bandit': ONLY('b') }, store));
    expect(arm).toBe('b');
    expect(store.writes).toEqual([{ test_id: 'ict-bandit', unit_id: 'u1', arm: 'b', block: 'school-9' }]);
  });

  test('after the weights move to another arm, the same unit still gets its first arm and nothing is rewritten', async () => {
    const store = memStore();
    await assignSticky({ ...TEST, unitId: 'u1' }, opts({ bandit_allocation_enabled: true, 'ab_bandit:ict-bandit': ONLY('b') }, store));
    ab._resetCache(); // the nightly bandit run wrote new weights
    const later = await assignSticky({ ...TEST, unitId: 'u1' },
      opts({ bandit_allocation_enabled: true, 'ab_bandit:ict-bandit': ONLY('c') }, store));
    expect(later).toBe('b');
    const fresh = await assignSticky({ ...TEST, unitId: 'u2' },
      opts({ bandit_allocation_enabled: true, 'ab_bandit:ict-bandit': ONLY('c') }, store));
    expect(fresh).toBe('c');
    expect(store.writes.map((w) => [w.unit_id, w.arm])).toEqual([['u1', 'b'], ['u2', 'c']]);
  });

  test('bandit flag absent = OFF: the card split decides, and the draw is still kept', async () => {
    const store = memStore();
    const arm = await assignSticky({ ...TEST, unitId: 'u3' }, opts({ 'ab_bandit:ict-bandit': ONLY('c') }, store));
    expect(arm).toBe(ab.armFor(TEST.salt, 'u3', TEST.sharesBp));
    expect(store.writes).toHaveLength(1);
  });

  test('a concluded test serves its switch winner over a held arm, and writes nothing', async () => {
    const store = memStore();
    store.rows.set('ict-bandit|u4', { arm: 'c' });
    const arm = await assignSticky({ ...TEST, unitId: 'u4' }, opts({ ab_bandit_demo: { winner: 'b', test_id: 'ict-bandit' } }, store));
    expect(arm).toBe('b');
    const newUnit = await assignSticky({ ...TEST, unitId: 'u5' }, opts({ ab_bandit_demo: { winner: 'b', test_id: 'ict-bandit' } }, store));
    expect(newUnit).toBe('b');
    expect(store.writes).toHaveLength(0);
  });

  test('two first calls race: the loser serves the arm that was stored', async () => {
    const store = memStore();
    let first = true;
    const racing = { ...store, read: async (t, u) => { if (first) { first = false; return null; } return store.read(t, u); },
      write: async (row) => { store.rows.set(`${row.test_id}|${row.unit_id}`, { arm: 'c' }); return { ok: false, conflict: true }; } };
    const arm = await assignSticky({ ...TEST, unitId: 'u6' },
      opts({ bandit_allocation_enabled: true, 'ab_bandit:ict-bandit': ONLY('b') }, racing));
    expect(arm).toBe('c');
  });

  test('a store that fails never throws: the unit is served a draw and the failure is logged', async () => {
    const lines = [];
    const broken = { read: async () => { throw new Error('db down'); }, write: async () => { throw new Error('db down'); } };
    const arm = await assignSticky({ ...TEST, unitId: 'u7' },
      opts({ bandit_allocation_enabled: true, 'ab_bandit:ict-bandit': ONLY('b') }, broken, { log: (m) => lines.push(m) }));
    expect(arm).toBe('b');
    expect(lines.join('\n')).toMatch(/ab-sticky/);
  });

  test('a caller without a testId is refused loudly, not silently unsticky', async () => {
    await expect(assignSticky({ ...TEST, testId: undefined, unitId: 'u8' }, opts({}, memStore()))).rejects.toThrow(/testId/);
  });
});
