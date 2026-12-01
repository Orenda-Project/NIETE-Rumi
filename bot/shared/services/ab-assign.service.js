// ab-assign.service.js — the one place a new A/B test picks an arm. Hash split + launch gate G1:
//   bucket = parseInt(sha256(`${salt}:${unitId}`).hex.slice(0, 8), 16) % 10000; arms take cumulative sharesBp ranges
//   in arm-key order. Identical to assign.py and sql/ab_bucket.sql (pinned by fixtures/assign_vectors.json).
// G1: a non-control arm is served only when the repo's ab/registry.json has {test_id, flag_key, card_sha256} for the
// flag (and the salt belongs to that test_id). Otherwise control and one log line per flag. A malformed or missing
// registry also serves control, and so does a flag key that does not start with ab_. A bare flag does nothing.
// The registry is read once per repo root and cached: a change to it needs a restart (a deploy).
'use strict';
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const HEX64 = /^[0-9a-f]{64}$/;
const REPO_ROOT = path.resolve(__dirname, '..', '..', '..');
const logged = new WeakMap();
const cache = new Map();

function bucket(salt, unitId) {
  const hex = crypto.createHash('sha256').update(`${salt}:${unitId}`, 'utf8').digest('hex');
  return parseInt(hex.slice(0, 8), 16) % 10000;
}

function armFor(salt, unitId, sharesBp) {
  const arms = Object.keys(sharesBp).sort();
  if (arms.reduce((s, a) => s + sharesBp[a], 0) !== 10000) throw new Error('sharesBp must add up to 10000');
  const b = bucket(salt, unitId);
  let edge = 0;
  for (const a of arms) {
    edge += sharesBp[a];
    if (b < edge) return a;
  }
  throw new Error('unreachable');
}

// Returns {ok: true, entries} or {ok: false, why}. Never throws.
function readRegistry(repoRoot) {
  const file = path.join(repoRoot, 'ab', 'registry.json');
  let data;
  try {
    data = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    return { ok: false, why: e.code === 'ENOENT' ? 'no ab/registry.json' : 'ab/registry.json is not valid JSON' };
  }
  const entries = Array.isArray(data) ? data : data && data.tests;
  if (!Array.isArray(entries)) return { ok: false, why: 'ab/registry.json has no tests list' };
  for (const e of entries) {
    if (!e || typeof e.test_id !== 'string' || typeof e.flag_key !== 'string' || !HEX64.test(e.card_sha256 || '')) {
      return { ok: false, why: 'ab/registry.json has an entry without test_id, flag_key and a card_sha256' };
    }
  }
  return { ok: true, entries };
}

function cachedRegistry(repoRoot) {
  if (!cache.has(repoRoot)) cache.set(repoRoot, readRegistry(repoRoot));
  return cache.get(repoRoot);
}

function logOnce(log, flagKey, why) {
  let seen = logged.get(log);
  if (!seen) logged.set(log, (seen = new Set()));
  if (seen.has(flagKey)) return;
  seen.add(flagKey);
  log(`ab-assign: ${flagKey} serves control only (${why}); a frozen card must be registered first (G1)`);
}

// test = {flagKey, unitId, salt, sharesBp, controlArm, switch?, sticky?, heldArm?, bandit?}; opts = {repoRoot, log}
// Order: switch winner > held arm (sticky callers) > bandit weights (sticky callers) > the card split.
function assignArm(test, opts = {}) {
  const log = opts.log || ((m) => console.warn(m));
  if (!String(test.flagKey).startsWith('ab_')) {
    logOnce(log, test.flagKey, 'a test flag key must start with ab_');
    return test.controlArm;
  }
  const reg = cachedRegistry(opts.repoRoot || REPO_ROOT);
  if (!reg.ok) {
    logOnce(log, test.flagKey, reg.why);
    return test.controlArm;
  }
  const entry = reg.entries.find((e) => e.flag_key === test.flagKey);
  if (!entry || !String(test.salt).startsWith(`${entry.test_id}:`)) {
    logOnce(log, test.flagKey, entry ? 'the salt is not this test\'s' : 'no registry entry for this flag');
    return test.controlArm;
  }
  const sw = test.switch;
  if (sw && typeof sw === 'object' && typeof sw.winner === 'string'
      && Object.prototype.hasOwnProperty.call(test.sharesBp, sw.winner)) return sw.winner;
  if (test.sticky === true) {
    if (typeof test.heldArm === 'string' && Object.prototype.hasOwnProperty.call(test.sharesBp, test.heldArm)) return test.heldArm;
    const bp = banditShares(test.bandit, test.sharesBp);
    if (bp) return armFor(test.salt, test.unitId, bp);
  }
  return armFor(test.salt, test.unitId, test.sharesBp);
}

// The bandit (bd-9nb6s0.25.1): test.bandit = app_settings ab_bandit:<test_id>, written nightly by ab-bandit.service.
// Its shares_bp are used only when the card has three or more arms (Amena, bd-9nb6s0.25), their arms are exactly the
// card's arms and they add up to 10000; otherwise null.
function banditShares(bandit, cardBp) {
  const bp = bandit && typeof bandit === 'object' ? bandit.shares_bp : null;
  if (!bp || typeof bp !== 'object') return null;
  const card = Object.keys(cardBp).sort();
  if (card.length < 3) return null;
  const mine = Object.keys(bp).sort();
  if (card.length !== mine.length || card.some((a, i) => a !== mine[i])) return null;
  if (mine.some((a) => !Number.isInteger(bp[a]) || bp[a] < 0)) return null;
  return mine.reduce((s, a) => s + bp[a], 0) === 10000 ? bp : null;
}

// The switch (bd-9nb6s0.6): once the ledger concludes a test, V1.10.13 writes {winner, test_id} under the flag's key.
// test.switch = that value serves the winner to every unit of a registered test; any other value leaves the split.
const switches = new Map();
const SWITCH_TTL_MS = 60000;

async function defaultReader(key) {
  const { data, error } = await require('../config/supabase')
    .from('app_settings').select('value').eq('key', key).maybeSingle();
  if (error) throw new Error(error.message);
  return data ? data.value : null;
}

// The flag's switch value, read at most once per ttl per key. Any failure reads as null (no switch).
async function readSwitch(flagKey, { reader = defaultReader, ttlMs = SWITCH_TTL_MS, now = Date.now } = {}) {
  const hit = switches.get(flagKey);
  if (hit && now() - hit.at <= ttlMs) return hit.value;
  let value = null;
  try {
    value = (await reader(flagKey)) ?? null;
  } catch (e) {
    value = null;
  }
  switches.set(flagKey, { value, at: now() });
  return value;
}

// A sticky caller (it stores each unit's arm and passes it back as heldArm) of a registry entry with
// allocation.kind 'bandit' also gets the bandit's weights, but only while app_settings bandit_allocation_enabled is JSON true.
// Flag absent = OFF: the weights are never read.
async function readBandit(test, opts) {
  if (test.sticky !== true) return null;
  const reg = cachedRegistry(opts.repoRoot || REPO_ROOT);
  const entry = reg.ok ? reg.entries.find((e) => e.flag_key === test.flagKey) : null;
  if (!entry || !entry.allocation || entry.allocation.kind !== 'bandit') return null;
  if ((await readSwitch('bandit_allocation_enabled', opts)) !== true) return null;
  return readSwitch(`ab_bandit:${entry.test_id}`, opts);
}

async function assignArmLive(test, opts = {}) {
  const sw = await readSwitch(test.flagKey, opts);
  return assignArm({ ...test, switch: sw, bandit: await readBandit(test, opts) }, opts);
}

module.exports = {
  bucket, armFor, readRegistry, assignArm, readSwitch, assignArmLive,
  _resetCache: () => { cache.clear(); switches.clear(); },
};
