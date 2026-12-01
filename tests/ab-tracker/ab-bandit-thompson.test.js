'use strict';
// The bandit's pure maths (bd-9nb6s0.25.1): Thompson P(best) from rollup rows, a floor per arm, warm-up, eligibility.
// Amena (bd-9nb6s0.25): the bandit runs only on a test with three or more arms; a two-arm test keeps its card split.
const T = require('../../bot/shared/services/ab-bandit/thompson');

const ALLOC = {
  kind: 'bandit', arms: ['a', 'b', 'c'], metric_id: 'child_came_back_7d', measure: 'binary', direction: 'higher',
  floor: 0.1, min_units_per_arm: 20, period_kind: 'day',
};

// n units per arm, `hits` of them scoring 1 on the metric (one row each, n=1 s=0|1).
function rows(arm, n, hits, metric = ALLOC.metric_id) {
  return Array.from({ length: n }, (_, i) => ({
    test_id: 't', arm, unit_id: `${arm}-${i}`, period_kind: 'day', metric_id: metric, n: 1, s: i < hits ? 1 : 0, ss: i < hits ? 1 : 0,
  }));
}

describe('samplers', () => {
  test('the PRNG is seeded and reproducible', () => {
    const a = T.rng(7); const b = T.rng(7);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
    expect(T.rng(8)()).not.toEqual(T.rng(7)());
  });

  test('beta draws have the right mean', () => {
    const r = T.rng(1);
    let s = 0;
    for (let i = 0; i < 4000; i += 1) s += T.beta(r, 3, 7);
    expect(s / 4000).toBeCloseTo(0.3, 1);
  });
});

describe('unitValues', () => {
  test('one value per unit = sum(s)/sum(n) across its periods; other metrics, period kinds and empty units are dropped', () => {
    const r = [
      { arm: 'a', unit_id: 'u1', period_kind: 'day', metric_id: 'm', n: 2, s: 1 },
      { arm: 'a', unit_id: 'u1', period_kind: 'day', metric_id: 'm', n: 2, s: 2 },
      { arm: 'a', unit_id: 'u2', period_kind: 'day', metric_id: 'm', n: 0, s: 0 },
      { arm: 'a', unit_id: 'u3', period_kind: 'week', metric_id: 'm', n: 1, s: 1 },
      { arm: 'b', unit_id: 'u4', period_kind: 'day', metric_id: 'other', n: 1, s: 1 },
    ];
    expect(T.unitValues(r, { metric_id: 'm', period_kind: 'day' })).toEqual({ a: [0.75] });
  });
});

describe('probBest', () => {
  test('a clear leader on a 0/1 measure gets P(best) near 1; equal arms near 0.5; reproducible by seed', () => {
    const lead = T.probBest({ a: Array(100).fill(0).map((_, i) => (i < 20 ? 1 : 0)), b: Array(100).fill(0).map((_, i) => (i < 60 ? 1 : 0)) },
      { measure: 'binary', direction: 'higher', draws: 4000, seed: 3 });
    expect(lead.b).toBeGreaterThan(0.99);
    expect(lead.a + lead.b).toBeCloseTo(1, 6);
    const tie = T.probBest({ a: rows('a', 100, 40).map((x) => x.s), b: rows('b', 100, 40).map((x) => x.s) },
      { measure: 'binary', direction: 'higher', draws: 4000, seed: 3 });
    expect(tie.a).toBeGreaterThan(0.35);
    expect(tie.a).toBeLessThan(0.65);
    expect(T.probBest({ a: [0, 1], b: [1, 1] }, { measure: 'binary', direction: 'higher', draws: 500, seed: 9 }))
      .toEqual(T.probBest({ a: [0, 1], b: [1, 1] }, { measure: 'binary', direction: 'higher', draws: 500, seed: 9 }));
  });

  test('direction lower makes the smaller arm the best (continuous, Normal)', () => {
    const vals = { a: Array.from({ length: 50 }, (_, i) => 10 + (i % 5)), b: Array.from({ length: 50 }, (_, i) => 4 + (i % 5)) };
    expect(T.probBest(vals, { measure: 'continuous', direction: 'lower', draws: 2000, seed: 1 }).b).toBeGreaterThan(0.99);
    expect(T.probBest(vals, { measure: 'continuous', direction: 'higher', draws: 2000, seed: 1 }).a).toBeGreaterThan(0.99);
  });
});

describe('weights', () => {
  test('the floor keeps every arm at or above it and the shares add up to 10000 bp', () => {
    const bp = T.toSharesBp(T.applyFloor({ a: 0, b: 1 }, 0.1));
    expect(bp).toEqual({ a: 1000, b: 9000 });
    const three = T.toSharesBp(T.applyFloor({ a: 0.333, b: 0.333, c: 0.334 }, 0.1));
    expect(Object.values(three).reduce((s, x) => s + x, 0)).toBe(10000);
    Object.values(three).forEach((x) => expect(x).toBeGreaterThanOrEqual(1000));
  });

  test('computeWeights: warm-up below min units in any arm keeps the card split (shares_bp null)', () => {
    const out = T.computeWeights({ rows: [...rows('a', 30, 5), ...rows('b', 19, 15), ...rows('c', 30, 5)], alloc: ALLOC, seed: 1 });
    expect(out.warmup).toBe(true);
    expect(out.shares_bp).toBeNull();
    expect(out.inputs.units).toEqual({ a: 30, b: 19, c: 30 });
  });

  test('computeWeights: past warm-up the leader gets more traffic, never the loser below the floor', () => {
    const out = T.computeWeights({ rows: [...rows('a', 200, 20), ...rows('b', 200, 120), ...rows('c', 200, 20)], alloc: ALLOC, seed: 1 });
    expect(out.warmup).toBe(false);
    expect(out.shares_bp.a).toBe(1000);
    expect(out.shares_bp.b).toBe(8000);
    expect(out.shares_bp.c).toBe(1000);
    expect(out.p_best.b).toBeGreaterThan(0.99);
    expect(out.inputs).toMatchObject({ units: { a: 200, b: 200, c: 200 }, sum: { a: 20, b: 120, c: 20 }, metric_id: ALLOC.metric_id, floor: 0.1 });
  });

  test('computeWeights: a two-arm test is skipped, no weights, whatever its data (the card split stays)', () => {
    const two = { ...ALLOC, arms: ['a', 'b'] };
    const out = T.computeWeights({ rows: [...rows('a', 200, 20), ...rows('b', 200, 120)], alloc: two, seed: 1 });
    expect(out).toMatchObject({ skipped: true, shares_bp: null, p_best: null });
    expect(out.why).toMatch(/three or more arms/);
  });
});

describe('eligible', () => {
  const lock = { status: 'running', unit_kind: 'phone_group', metric_ids: [ALLOC.metric_id], call: null };
  test('the minimum is three arms', () => expect(T.MIN_ARMS).toBe(3));
  test('a running phone-group or teacher test on its deciding metric is eligible', () => {
    expect(T.eligible(lock, ALLOC)).toEqual({ ok: true });
    expect(T.eligible({ ...lock, unit_kind: 'teacher', status: 'planned' }, ALLOC)).toEqual({ ok: true });
  });
  test.each([
    [{ ...lock, unit_kind: 'school' }, ALLOC, /school/],
    [{ ...lock, status: 'concluded' }, ALLOC, /concluded/],
    [{ ...lock, call: 'roll_out_b' }, ALLOC, /call/],
    [{ ...lock, metric_ids: ['other'] }, ALLOC, /metric/],
    [null, ALLOC, /no ab_card_lock row/],
    [lock, { ...ALLOC, floor: 0.05 }, /floor/],
    [lock, { ...ALLOC, kind: 'fixed' }, /not a bandit/],
    [lock, { ...ALLOC, measure: 'ordinal' }, /measure/],
    [lock, { ...ALLOC, arms: ['a'] }, /three or more arms/],
    [lock, { ...ALLOC, arms: ['a', 'b'] }, /three or more arms/],
  ])('refuses with a plain reason (%#)', (l, a, why) => {
    const r = T.eligible(l, a);
    expect(r.ok).toBe(false);
    expect(r.why).toMatch(why);
  });
});
