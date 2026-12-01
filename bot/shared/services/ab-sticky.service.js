'use strict';
/**
 * The sticky caller (bd-9nb6s0.25, Amena 1 Dec): once a unit (a teacher) is in an arm, it stays there while the
 * bandit's traffic shifts toward the leader. Only a sticky caller ever gets bandit weights (ab-assign readBandit), so
 * a test that wants the bandit calls assignSticky, not assignArm.
 *
 *   1. read the unit's arm from ab_assignment (test_id, unit_id) — the heldArm
 *   2. assignArmLive({...test, sticky: true, heldArm}) — switch winner > held arm > bandit weights > card split
 *   3. no held arm and no switch winner: record the draw, so the next call holds it. Two racing first calls: the
 *      loser reads back the stored arm and serves that, so a unit never sees two arms.
 * A concluded test's switch winner writes nothing (the test is over). The bandit itself stays behind
 * bandit_allocation_enabled; with it absent the card split decides, and the draw is still kept.
 * Never throws on a store failure: it logs, serves the draw, and the next call draws the same arm again unless the
 * weights moved in between. test = {testId, flagKey, unitId, salt, sharesBp, controlArm, block?}.
 */
const AB = require('./ab-assign.service');

function defaultStore() {
  const db = () => require('../config/supabase');
  return {
    async read(testId, unitId) {
      const { data, error } = await db().from('ab_assignment').select('arm')
        .eq('test_id', testId).eq('unit_id', unitId).maybeSingle();
      if (error) throw new Error(error.code || error.message);
      return data && typeof data.arm === 'string' ? data.arm : null;
    },
    async write(row) {
      const { error } = await db().from('ab_assignment').insert(row);
      if (!error) return { ok: true };
      if (error.code === '23505') return { ok: false, conflict: true };
      throw new Error(error.code || error.message);
    },
  };
}

function defaultLog(m) {
  require('../utils/logger').logToFile(m, {}, 'warn');
}

async function readHeld(store, test, log) {
  try {
    return await store.read(test.testId, test.unitId);
  } catch (e) {
    log(`ab-sticky: ${test.testId} could not read the held arm (${e && e.message}); serving a fresh draw`);
    return null;
  }
}

const isCardArm = (test, arm) => typeof arm === 'string' && Object.prototype.hasOwnProperty.call(test.sharesBp, arm);

async function assignSticky(test, opts = {}) {
  if (!test || typeof test.testId !== 'string' || !test.testId) {
    throw new Error('ab-sticky: a sticky caller must name its testId (the ab_assignment test_id)');
  }
  const store = opts.store || defaultStore();
  const log = opts.log || defaultLog;
  const held = await readHeld(store, test, log);
  const arm = await AB.assignArmLive({ ...test, sticky: true, heldArm: held }, opts);
  if (held) return arm;

  const sw = await AB.readSwitch(test.flagKey, opts);
  if (sw && typeof sw === 'object' && isCardArm(test, sw.winner)) return arm;

  try {
    const res = await store.write({ test_id: test.testId, unit_id: test.unitId, arm, block: test.block ?? null });
    if (res && res.conflict) {
      const stored = await readHeld(store, test, log);
      if (isCardArm(test, stored)) return stored;
    }
  } catch (e) {
    log(`ab-sticky: ${test.testId} could not record ${arm} (${e && e.message}); served it anyway`);
  }
  return arm;
}

module.exports = { assignSticky };
