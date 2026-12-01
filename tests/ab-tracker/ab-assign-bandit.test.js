'use strict';
// assignArm with a bandit (bd-9nb6s0.25.1): switch winner > held arm (sticky) > bandit weights > card split.
// Bandit weights only when bandit_allocation_enabled is JSON true, the registry entry opts in, the caller is sticky and the
// weight arms are the card's arms. Flag absent = OFF: the card split, and nothing read beyond the flag.
// Amena (bd-9nb6s0.25): weights only for a card with three or more arms; a two-arm card keeps its split.
const fs = require('fs');
const os = require('os');
const path = require('path');
const ab = require('../../bot/shared/services/ab-assign.service');

const SHA = 'a'.repeat(64);
const ALLOC = { kind: 'bandit', arms: ['a', 'b', 'c'], metric_id: 'm', measure: 'binary', direction: 'higher', floor: 0.1 };
const ENTRY = { test_id: 'ict-bandit', flag_key: 'ab_bandit_demo', card_sha256: SHA, allocation: ALLOC };
const BASE = { flagKey: 'ab_bandit_demo', salt: 'ict-bandit:2026-12:v1', sharesBp: { a: 3334, b: 3333, c: 3333 }, controlArm: 'a' };
const ALL_B = { shares_bp: { a: 0, b: 10000, c: 0 } }; // impossible under the floor, but makes the precedence visible

function repo(entries) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ab-bandit-'));
  fs.mkdirSync(path.join(dir, 'ab'));
  fs.writeFileSync(path.join(dir, 'ab', 'registry.json'), JSON.stringify({ tests: entries }));
  return dir;
}
const quiet = { log: () => {} };
// a unit that the even card split puts in arm a
const unitA = () => Array.from({ length: 200 }, (_, i) => `u${i}`).find((u) => ab.armFor(BASE.salt, u, BASE.sharesBp) === 'a');

beforeEach(() => ab._resetCache());

describe('assignArm precedence', () => {
  const opts = () => ({ ...quiet, repoRoot: repo([ENTRY]) });

  test('bandit weights decide a sticky unit with no held arm', () => {
    expect(ab.assignArm({ ...BASE, unitId: unitA(), sticky: true, bandit: ALL_B }, opts())).toBe('b');
  });
  test('a held arm wins over the bandit weights', () => {
    expect(ab.assignArm({ ...BASE, unitId: unitA(), sticky: true, heldArm: 'a', bandit: ALL_B }, opts())).toBe('a');
  });
  test('the switch winner wins over a held arm', () => {
    expect(ab.assignArm({ ...BASE, unitId: unitA(), sticky: true, heldArm: 'a', bandit: ALL_B, switch: { winner: 'b' } }, opts())).toBe('b');
  });
  test('a caller that is not sticky gets the card split, weights ignored', () => {
    expect(ab.assignArm({ ...BASE, unitId: unitA(), bandit: ALL_B }, opts())).toBe('a');
  });
  test('weights whose arms are not the card arms are ignored', () => {
    expect(ab.assignArm({ ...BASE, unitId: unitA(), sticky: true, bandit: { shares_bp: { a: 0, b: 0, z: 10000 } } }, opts())).toBe('a');
  });
  test('a two-arm card ignores the bandit weights (the bandit needs three or more arms)', () => {
    const two = { ...BASE, sharesBp: { a: 5000, b: 5000 } };
    const u2 = Array.from({ length: 200 }, (_, i) => `u${i}`).find((u) => ab.armFor(two.salt, u, two.sharesBp) === 'a');
    expect(ab.assignArm({ ...two, unitId: u2, sticky: true, bandit: { shares_bp: { a: 0, b: 10000 } } }, opts())).toBe('a');
  });
  test('a held arm that is not a card arm is ignored', () => {
    expect(ab.assignArm({ ...BASE, unitId: unitA(), sticky: true, heldArm: 'zz' }, opts())).toBe('a');
  });
  test('an unregistered flag still serves control, weights or not', () => {
    expect(ab.assignArm({ ...BASE, unitId: unitA(), sticky: true, heldArm: 'b', bandit: ALL_B }, { ...quiet, repoRoot: repo([]) })).toBe('a');
  });
});

describe('assignArmLive reads the bandit only when it may', () => {
  function reader(values) {
    const keys = [];
    return { keys, reader: async (k) => { keys.push(k); return values[k] ?? null; } };
  }
  const u = () => unitA();

  test('flag on + opted-in entry + sticky: reads the weights and uses them', async () => {
    const r = reader({ bandit_allocation_enabled: true, 'ab_bandit:ict-bandit': ALL_B });
    const arm = await ab.assignArmLive({ ...BASE, unitId: u(), sticky: true }, { ...quiet, repoRoot: repo([ENTRY]), reader: r.reader });
    expect(arm).toBe('b');
    expect(r.keys).toEqual(expect.arrayContaining(['ab_bandit_demo', 'bandit_allocation_enabled', 'ab_bandit:ict-bandit']));
  });

  test('flag absent = OFF: card split, and the weights are never read', async () => {
    const r = reader({ 'ab_bandit:ict-bandit': ALL_B });
    const arm = await ab.assignArmLive({ ...BASE, unitId: u(), sticky: true }, { ...quiet, repoRoot: repo([ENTRY]), reader: r.reader });
    expect(arm).toBe('a');
    expect(r.keys).not.toContain('ab_bandit:ict-bandit');
  });

  test.each([['string "true"', 'true'], ['object', { on: true }]])('a flag that is not JSON true (%s) is OFF', async (_, v) => {
    const r = reader({ bandit_allocation_enabled: v, 'ab_bandit:ict-bandit': ALL_B });
    expect(await ab.assignArmLive({ ...BASE, unitId: u(), sticky: true }, { ...quiet, repoRoot: repo([ENTRY]), reader: r.reader })).toBe('a');
  });

  test('an entry without allocation.kind bandit never reads the bandit keys', async () => {
    const r = reader({ bandit_allocation_enabled: true, 'ab_bandit:ict-bandit': ALL_B });
    const { allocation, ...plain } = ENTRY;
    expect(await ab.assignArmLive({ ...BASE, unitId: u(), sticky: true }, { ...quiet, repoRoot: repo([plain]), reader: r.reader })).toBe('a');
    expect(r.keys).toEqual(['ab_bandit_demo']);
  });

  test('a caller that is not sticky never reads the bandit keys', async () => {
    const r = reader({ bandit_allocation_enabled: true, 'ab_bandit:ict-bandit': ALL_B });
    expect(await ab.assignArmLive({ ...BASE, unitId: u() }, { ...quiet, repoRoot: repo([ENTRY]), reader: r.reader })).toBe('a');
    expect(r.keys).toEqual(['ab_bandit_demo']);
  });

  test('a reader that throws falls back to the card split', async () => {
    const reader2 = async (k) => { if (k !== 'ab_bandit_demo') throw new Error('down'); return null; };
    expect(await ab.assignArmLive({ ...BASE, unitId: u(), sticky: true }, { ...quiet, repoRoot: repo([ENTRY]), reader: reader2 })).toBe('a');
  });
});
