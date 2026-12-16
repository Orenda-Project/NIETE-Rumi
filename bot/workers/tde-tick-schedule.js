'use strict';
/**
 * Ticks the nightly TDE job (shared/services/teacher-development/tde-tick.service.js) on the worker (queue #489). Main-queue replicas
 * only; a boot tick FIRST_MS after boot, then hourly from that tick (the pattern of teacher-activity-schedule.js). Every tick asks
 * the run whether it is due: off unless app_settings tde_live is on; due from the engine rule tick.time_pkt (03:00 Pakistan) for
 * 90 minutes; one worker runs it once per Pakistan date (claim + marker). What a decision does is decided by tde_act, not here.
 * Right after each tick the TDE teacher messages job runs (queue #492, messages/tde-messages.service.js): off unless app_settings tde_messages
 * says otherwise, and it only ever reaches the teachers that switch lists. A failure in one never stops the other.
 */
const { logToFile } = require('../shared/utils/logger');

const FIRST_MS = 4 * 60 * 1000;
const TICK_MS = 60 * 60 * 1000;

function scheduleTdeTick({
  worker: w = null, hasMainQueue = false, setIntervalFn = setInterval, setTimeoutFn = setTimeout,
  run = (...a) => require('../shared/services/teacher-development/tde-tick.service').run(...a),
  runMessages = (...a) => require('../shared/services/teacher-development/messages/tde-messages.service').run(...a),
} = {}) {
  if (!hasMainQueue) {
    logToFile('TDE tick job not scheduled on this replica', { reason: 'no main queue' });
    return null;
  }
  const tick = async () => {
    if (w && w.isShuttingDown) return null;
    let result = null;
    try {
      result = await run();
    } catch (error) {
      logToFile('Error in the TDE tick job (non-fatal)', { error: error && error.message }, 'error');
    }
    try {
      await runMessages();
    } catch (error) {
      logToFile('Error in the TDE messages job (non-fatal)', { error: error && error.message }, 'error');
    }
    return result;
  };
  let timer = null;
  const first = setTimeoutFn(() => {
    timer = setIntervalFn(tick, TICK_MS);
    if (timer && typeof timer.unref === 'function') timer.unref();
    return tick();
  }, FIRST_MS);
  if (first && typeof first.unref === 'function') first.unref();
  logToFile('TDE tick job scheduled (hourly + boot, main-queue replicas; a no-op until app_settings tde_live is on)');
  return { tick, get timer() { return timer; } };
}

module.exports = { scheduleTdeTick, FIRST_MS, TICK_MS };
