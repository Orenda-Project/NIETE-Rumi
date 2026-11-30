'use strict';
/**
 * The A/B bandit's nightly step (bd-9nb6s0.25.1). The tracker cron calls recompute() after a rollup that ran (so every
 * rollup guard held), after the ledger and the switch. For each ab/registry.json entry with allocation.kind 'bandit':
 *   1. eligibility against its ab_card_lock row (thompson.eligible): refused with a plain logged reason otherwise
 *   2. at most once per PKT day: read its rollup rows, compute Thompson weights with the card's floor
 *   3. write app_settings 'ab_bandit:<test_id>' = {test_id, as_of, shares_bp, p_best, warmup, inputs, log[]}
 *      where log carries every change with its inputs (capped at LOG_CAP), and one Axiom line per write.
 * OFF unless app_settings bandit_allocation_enabled is JSON true: then the flag is the only read and nothing is written.
 * ab-assign reads the same key, and only for a sticky caller (a unit keeps its arm once assigned).
 * No new table: the weights and their log live in app_settings (Rule 15). Never throws.
 */
const { logToFile } = require('../../utils/logger');
const T = require('./thompson');

const FLAG = 'bandit_allocation_enabled';
const LOG_CAP = 200;
const PAGE = 1000;
const keyFor = (testId) => `ab_bandit:${testId}`;
const db = () => require('../../config/supabase');

// The PKT (UTC+5, no DST) calendar day.
function pktDay(now) {
  return new Date(now().getTime() + 5 * 3600 * 1000).toISOString().slice(0, 10);
}

async function defaultReadSetting(key) {
  const { data, error } = await db().from('app_settings').select('value').eq('key', key).maybeSingle();
  if (error) throw new Error(error.message);
  return data ? data.value : null;
}

async function defaultReadLock(testId) {
  const { data, error } = await db().from('ab_card_lock')
    .select('test_id, status, unit_kind, metric_ids, call').eq('test_id', testId).maybeSingle();
  if (error) throw new Error(error.message);
  return data || null;
}

async function defaultReadRollup(testId, alloc) {
  const out = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await db().from('ab_rollup_unit_period')
      .select('arm, unit_id, period_kind, metric_id, n, s')
      .eq('test_id', testId).eq('metric_id', alloc.metric_id).eq('period_kind', alloc.period_kind || 'day')
      .order('unit_id').order('period')
      .range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    out.push(...(data || []));
    if (!data || data.length < PAGE) return out;
  }
}

async function defaultWriteSetting(key, value) {
  const { error } = await db().from('app_settings').upsert(
    { key, value, description: 'A/B bandit weights (bd-9nb6s0.25.1): written by the tracker cron, read by ab-assign', updated_at: new Date().toISOString() },
    { onConflict: 'key' },
  );
  if (error) throw new Error(error.message);
}

function defaultEntries() {
  const ab = require('../ab-assign.service');
  const reg = ab.readRegistry(require('path').resolve(__dirname, '..', '..', '..', '..'));
  return reg.ok ? reg.entries : [];
}

async function one(entry, { readSetting, readLock, readRollup, writeSetting, now, seed }) {
  const testId = entry.test_id;
  const alloc = entry.allocation;
  const lock = await readLock(testId);
  const ok = T.eligible(lock, alloc);
  if (!ok.ok) {
    logToFile('A/B bandit: refused, the card split stays', { test_id: testId, why: ok.why }, 'warn');
    return { test_id: testId, outcome: 'refused', why: ok.why };
  }
  const day = pktDay(now);
  const prev = await readSetting(keyFor(testId));
  if (prev && prev.as_of === day) return { test_id: testId, outcome: 'done_today' };
  const rows = await readRollup(testId, alloc);
  const w = T.computeWeights({ rows, alloc, seed: seed ?? Number(day.replace(/-/g, '')) });
  const change = { as_of: day, at: now().toISOString(), shares_bp: w.shares_bp, p_best: w.p_best, warmup: w.warmup, inputs: w.inputs };
  const log = [...(prev && Array.isArray(prev.log) ? prev.log : []), change].slice(-LOG_CAP);
  await writeSetting(keyFor(testId), { test_id: testId, ...change, log });
  logToFile('A/B bandit: weights written', { test_id: testId, ...change });
  return { test_id: testId, outcome: 'written' };
}

async function recompute({
  readSetting = defaultReadSetting,
  readLock = defaultReadLock,
  readRollup = defaultReadRollup,
  writeSetting = defaultWriteSetting,
  entries,
  now = () => new Date(),
  seed,
} = {}) {
  let flag = null;
  try {
    flag = await readSetting(FLAG);
  } catch (_) {
    flag = null;
  }
  if (flag !== true) return { outcome: 'off' };
  const list = (entries || defaultEntries()).filter((e) => e && e.allocation && e.allocation.kind === 'bandit');
  const tests = [];
  for (const entry of list) {
    try {
      tests.push(await one(entry, { readSetting, readLock, readRollup, writeSetting, now, seed }));
    } catch (e) {
      logToFile('❌ A/B bandit: step failed, the card split stays', { test_id: entry.test_id, error: e && e.message }, 'error');
      tests.push({ test_id: entry.test_id, outcome: 'failed', error: e && e.message });
    }
  }
  return { outcome: 'ran', tests };
}

module.exports = { recompute, pktDay, keyFor, FLAG, LOG_CAP };
