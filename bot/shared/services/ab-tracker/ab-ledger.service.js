'use strict';
/**
 * The A/B ledger's two cron steps. The tracker cron calls both after a rollup that ran, so they inherit every rollup
 * guard (replica check, the ab_tracker_rollup_enabled switch, one caller per slot).
 *   advance() (bd-9nb6s0.2, V1.10.12): ab_ledger_advance counts each test's units and moves it planned -> running
 *     (first unit assigned) -> concluded (decide.py wrote a call).
 *   flip() (bd-9nb6s0.6, V1.10.13): ab_ledger_switch hands each concluded test's winner to everyone through its
 *     switch_key in app_settings, or records a pending flip with its SQL for a person to run. From V1.10.17
 *     (bd-9nb6s0.24) it moves by itself only when auto_switch_significant_enabled is JSON true, the call crossed the
 *     band and the test is not a bandit; it returns flipped_tests[] and held[] (newly pending, with why), and flip()
 *     logs one line per test, all under one correlation id per run.
 * Neither throws: a database without the migration answers not_installed, any other error failed; the cron's exit
 * code stays the rollup's.
 */
const { logToFile } = require('../../utils/logger');
const { runWithCorrelation, generateCorrelationId } = require('../../utils/structured-logger');

const MISSING = new Set(['PGRST202', '42883']);
const defaultWriter = () => require('../../config/supabase');

async function callRpc(fn, done, writer) {
  try {
    const { data, error } = await writer().rpc(fn);
    if (error && MISSING.has(error.code)) {
      logToFile(`A/B ledger: ${fn} is not installed on this database yet`, { code: error.code }, 'warn');
      return { outcome: 'not_installed' };
    }
    if (error) {
      logToFile(`❌ A/B ledger: ${fn} failed`, { code: error.code, error: error.message }, 'error');
      return { outcome: 'failed', error: error.message };
    }
    return { outcome: done, ...data };
  } catch (e) {
    logToFile(`❌ A/B ledger: ${fn} threw`, { error: e && e.message }, 'error');
    return { outcome: 'failed', error: e && e.message };
  }
}

const advance = ({ writer = defaultWriter } = {}) => callRpc('ab_ledger_advance', 'advanced', writer);

// bd-9nb6s0.24: the notice for a test's owner (the card's owner label, never a phone or email): which test, what
// moved, why and how to undo. 'moved' = the switch fired; 'held' with would_switch = a dry run, nobody moved.
const WHY = {
  roll_out: 'B beat A clearly', roll_out_learning_unproven: 'B beat A clearly (children\'s learning not yet proven)',
  b_worse: 'B was worse than A',
};
function ownerNotice(t, kind) {
  const why = WHY[t.call] || String(t.call || 'the read');
  const text = kind === 'moved'
    ? `A/B test ${t.test_id} switched by itself: everyone now gets arm ${t.winner}. Why: ${why}. `
      + `To undo, run: ${t.undo_sql}`
    : `A/B test ${t.test_id} would have switched everyone to arm ${t.winner} (${why}), but automatic switching is `
      + 'off, so nobody moved. A person can make the switch from its pending SQL.';
  return { owner: t.owner, text };
}

const flip = ({ writer = defaultWriter } = {}) => runWithCorrelation(generateCorrelationId(), async () => {
  const out = await callRpc('ab_ledger_switch', 'switched', writer);
  const { flipped_tests: moved = [], held = [], ...rest } = out;
  const notice = (t, kind, label) => logToFile('A/B switch: owner notice',
    { testId: t.test_id, kind: label, ...ownerNotice(t, kind) }, 'info');
  for (const t of moved) {
    logToFile('A/B switch: moved to the winner', { testId: t.test_id, winner: t.winner, call: t.call }, 'info');
    notice(t, 'moved', 'moved');
  }
  for (const t of held) {
    logToFile('A/B switch: held for a person', { testId: t.test_id, call: t.call, why: t.why }, 'info');
    if (t.would_switch === true) notice(t, 'held', 'would_have_switched');
  }
  return rest;
});

module.exports = { advance, flip, ownerNotice };
