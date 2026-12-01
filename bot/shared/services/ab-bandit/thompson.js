'use strict';
/**
 * The A/B bandit's maths (bd-9nb6s0.25.1). Pure: no I/O, no clock, every draw from a seeded PRNG.
 *
 * Rule (Amena, 30 Nov): a bandit only for a test randomised by teacher or by phone group, whose deciding measure is
 * short-horizon. Never a school-split test: those are read on the sequential band, which needs the fixed split.
 *
 * Thompson sampling on the deciding measure. One value per unit = sum(s) / sum(n) over its rollup rows.
 *   binary      Beta(1 + successes, 1 + failures) per arm, successes = sum of unit values (each 0..1)
 *   continuous  Normal(mean, var / units) per arm (the posterior of the mean under a flat prior)
 * P(best) = share of draws in which the arm is best (largest, or smallest when direction is 'lower').
 * Weights = floor + (1 - floor * arms) * P(best): every arm keeps at least the floor; the rest follows P(best).
 * Warm-up: fewer than min_units_per_arm units with data in any arm keeps the card split (shares_bp null).
 * Arms (Amena, bd-9nb6s0.25): the bandit runs only on a test with MIN_ARMS (3) or more arms; a two-arm test keeps its
 * card split (eligible refuses it, computeWeights skips it). The bandit never calls a winner (DESIGN.md D2).
 */

const DEFAULT_DRAWS = 4000;
const MIN_FLOOR = 0.1;
const MIN_ARMS = 3;
const ARMS_WHY = 'a bandit needs three or more arms (a two-arm test keeps its card split)';
const LIVE_UNIT_KINDS = new Set(['teacher', 'phone_group']);

function rng(seed) {
  let a = (Number(seed) >>> 0) || 0x9e3779b9;
  return function mulberry32() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function normal(r) {
  let u = 0;
  while (u === 0) u = r();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r());
}

// Marsaglia-Tsang; shape < 1 boosted by U^(1/shape).
function gamma(r, shape) {
  if (shape < 1) return gamma(r, shape + 1) * Math.pow(r() || Number.MIN_VALUE, 1 / shape);
  const d = shape - 1 / 3;
  const c = 1 / Math.sqrt(9 * d);
  for (;;) {
    let x; let v;
    do {
      x = normal(r);
      v = 1 + c * x;
    } while (v <= 0);
    v = v * v * v;
    const u = r();
    if (u < 1 - 0.0331 * x * x * x * x) return d * v;
    if (Math.log(u) < 0.5 * x * x + d * (1 - v + Math.log(v))) return d * v;
  }
}

function beta(r, a, b) {
  const x = gamma(r, a);
  return x / (x + gamma(r, b));
}

// {arm: [one value per unit]} for one metric and period kind. Units with no n are dropped.
function unitValues(rows, { metric_id, period_kind = 'day' }) {
  const acc = new Map();
  for (const row of rows || []) {
    if (!row || row.metric_id !== metric_id || (row.period_kind || 'day') !== period_kind) continue;
    const key = `${row.arm}\u0000${row.unit_id}`;
    const cur = acc.get(key) || { arm: row.arm, n: 0, s: 0 };
    cur.n += Number(row.n) || 0;
    cur.s += Number(row.s) || 0;
    acc.set(key, cur);
  }
  const out = {};
  for (const { arm, n, s } of acc.values()) {
    if (n <= 0) continue;
    (out[arm] = out[arm] || []).push(s / n);
  }
  return out;
}

function summary(values) {
  const k = values.length;
  const sum = values.reduce((s, x) => s + x, 0);
  const mean = k ? sum / k : 0;
  const v = k > 1 ? values.reduce((s, x) => s + (x - mean) * (x - mean), 0) / (k - 1) : 0;
  return { k, sum, mean, var: v };
}

function drawer(stats, measure, r) {
  if (measure === 'binary') {
    const succ = Math.min(Math.max(stats.sum, 0), stats.k);
    return () => beta(r, 1 + succ, 1 + stats.k - succ);
  }
  const sd = Math.sqrt((stats.var || 0) / Math.max(stats.k, 1));
  return () => stats.mean + sd * normal(r);
}

// {arm: values[]} -> {arm: P(best)}. Ties in a draw go to the first arm in sorted order.
function probBest(byArm, { measure, direction = 'higher', draws = DEFAULT_DRAWS, seed = 1 }) {
  const arms = Object.keys(byArm).sort();
  const r = rng(seed);
  const draw = arms.map((a) => drawer(summary(byArm[a] || []), measure, r));
  const wins = arms.map(() => 0);
  const better = direction === 'lower' ? (x, y) => x < y : (x, y) => x > y;
  for (let i = 0; i < draws; i += 1) {
    let best = 0;
    let bestV = draw[0]();
    for (let j = 1; j < arms.length; j += 1) {
      const v = draw[j]();
      if (better(v, bestV)) { best = j; bestV = v; }
    }
    wins[best] += 1;
  }
  return Object.fromEntries(arms.map((a, j) => [a, wins[j] / draws]));
}

function applyFloor(pBest, floor) {
  const arms = Object.keys(pBest).sort();
  const free = Math.max(0, 1 - floor * arms.length);
  return Object.fromEntries(arms.map((a) => [a, floor + free * pBest[a]]));
}

// Weights (sum 1) -> basis points summing to exactly 10000; the rounding rest goes to the largest weight.
function toSharesBp(w) {
  const arms = Object.keys(w).sort();
  const bp = Object.fromEntries(arms.map((a) => [a, Math.floor(w[a] * 10000 + 1e-9)]));
  const rest = 10000 - arms.reduce((s, a) => s + bp[a], 0);
  const top = arms.reduce((m, a) => (w[a] > w[m] ? a : m), arms[0]);
  bp[top] += rest;
  return bp;
}

function computeWeights({ rows, alloc, seed = 1, draws = DEFAULT_DRAWS }) {
  if (!Array.isArray(alloc.arms) || alloc.arms.length < MIN_ARMS) {
    return { skipped: true, why: ARMS_WHY, warmup: false, shares_bp: null, p_best: null, inputs: null };
  }
  const values = unitValues(rows, alloc);
  const byArm = Object.fromEntries(alloc.arms.map((a) => [a, values[a] || []]));
  const stats = Object.fromEntries(alloc.arms.map((a) => [a, summary(byArm[a])]));
  const inputs = {
    metric_id: alloc.metric_id, period_kind: alloc.period_kind || 'day', measure: alloc.measure,
    direction: alloc.direction || 'higher', floor: alloc.floor, draws, seed,
    units: Object.fromEntries(alloc.arms.map((a) => [a, stats[a].k])),
    sum: Object.fromEntries(alloc.arms.map((a) => [a, stats[a].sum])),
    mean: Object.fromEntries(alloc.arms.map((a) => [a, stats[a].mean])),
  };
  const minUnits = Number(alloc.min_units_per_arm) || 20;
  if (alloc.arms.some((a) => stats[a].k < minUnits)) return { warmup: true, shares_bp: null, p_best: null, inputs };
  const pBest = probBest(byArm, { measure: alloc.measure, direction: alloc.direction, draws, seed });
  return { warmup: false, shares_bp: toSharesBp(applyFloor(pBest, alloc.floor)), p_best: pBest, inputs };
}

// lock = the test's ab_card_lock row. {ok:true} or {ok:false, why} in words an operator can act on.
function eligible(lock, alloc) {
  if (!alloc || alloc.kind !== 'bandit') return { ok: false, why: 'the registry entry is not a bandit (allocation.kind)' };
  if (!Array.isArray(alloc.arms) || alloc.arms.length < MIN_ARMS) return { ok: false, why: ARMS_WHY };
  if (!['binary', 'continuous'].includes(alloc.measure)) return { ok: false, why: 'the measure must be binary or continuous' };
  const floor = Number(alloc.floor);
  if (!(floor >= MIN_FLOOR && floor <= 1 / alloc.arms.length)) {
    return { ok: false, why: `the floor must be between ${MIN_FLOOR} and 1/arms` };
  }
  if (!lock) return { ok: false, why: 'no ab_card_lock row for this test (freeze the card first)' };
  if (lock.unit_kind === 'school') {
    return { ok: false, why: 'a school-split test is read on the sequential band, which needs the fixed split: no bandit' };
  }
  if (!LIVE_UNIT_KINDS.has(lock.unit_kind)) return { ok: false, why: `unit ${lock.unit_kind} is not teacher or phone_group` };
  if (lock.status === 'concluded') return { ok: false, why: 'the test is concluded' };
  if (lock.call) return { ok: false, why: 'the test already has a call' };
  if (!Array.isArray(lock.metric_ids) || !lock.metric_ids.includes(alloc.metric_id)) {
    return { ok: false, why: `the deciding metric ${alloc.metric_id} is not on the frozen card` };
  }
  return { ok: true };
}

module.exports = {
  rng, normal, gamma, beta, unitValues, probBest, applyFloor, toSharesBp, computeWeights, eligible, MIN_FLOOR, MIN_ARMS,
};
